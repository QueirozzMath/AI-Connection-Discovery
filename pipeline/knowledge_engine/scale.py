"""Goal-driven, restartable annual baseline growth with bounded disk/CPU sessions.

Run against a dedicated volume. Progress is reconstructed from committed imports,
not from downloaded files, log lines or requested record counts.
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import resource
import shutil
import sys
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor
from multiprocessing import get_context

from pipeline.pubmed_bulk import download_verified
from .ingest import BASE, listing
from .store import apply_batch, connect, convert, digest, identity, revision

GIB=1024**3
MANIFEST='baseline-manifest.json'
STATUS='scale-status.json'


def rss_mib():
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/(GIB/1024 if sys.platform=='darwin' else 1024),1)


def atomic_json(path,obj):
    tmp=path.with_suffix('.tmp')
    with tmp.open('w',encoding='utf-8') as f:
        json.dump(obj,f,ensure_ascii=False,indent=2)
        f.write('\n');f.flush();os.fsync(f.fileno())
    tmp.replace(path)


def baseline_manifest(files, year):
    if not files:
        raise ValueError('Official baseline listing is empty')
    ids=[identity(Path(f)) for f in files]
    if any(e!=year-2000 for e,_ in ids) or [n for _,n in ids]!=list(range(1,len(files)+1)):
        raise ValueError('Manifest is not a contiguous baseline of the requested edition')
    payload={'edition':year,'files':files,'expectedBatches':len(files),'source':BASE+'/baseline/'}
    payload['sha256']=hashlib.sha256(json.dumps(payload,sort_keys=True,separators=(',',':')).encode()).hexdigest()
    return payload


def existing_prefix(db, manifest):
    imports=db.execute('SELECT edition,batch,kind FROM imports ORDER BY batch').fetchall()
    if any(e!=manifest['edition']-2000 or kind!='baseline' or n!=i
           for i,(e,n,kind) in enumerate(imports,1)):
        raise ValueError('Use a fresh root beginning at batch 1; partial samples and updated catalogs cannot be backfilled')
    if len(imports)>manifest['expectedBatches']:
        raise ValueError('Catalog exceeds manifest')
    old=db.execute("SELECT value FROM settings WHERE key='baseline_expected'").fetchone()
    if old and int(old[0])!=manifest['expectedBatches']:
        raise ValueError('Baseline length changed; preserve the existing edition and inspect source')
    return len(imports)


def pin_manifest(root,db,manifest):
    completed=existing_prefix(db,manifest)
    path=root/MANIFEST
    if path.exists():
        if json.loads(path.read_text())!=manifest:
            raise ValueError('Baseline listing changed; refusing to mix manifests')
    else:
        atomic_json(path,manifest)
    db.execute("INSERT INTO settings VALUES ('baseline_expected',?) ON CONFLICT DO UPDATE SET value=excluded.value",
               [str(manifest['expectedBatches'])])
    return completed


def usage(path):
    total=0
    for p in path.rglob('*'):
        try:
            if p.is_file():total+=p.stat().st_size
        except FileNotFoundError:
            # Prefetch may atomically rename a temporary raw XML during this walk.
            pass
    return total


def disk_snapshot(root):
    return {'rootBytes':usage(root),'freeBytes':shutil.disk_usage(root).free,
            'duckdbBytes':(root/'catalog.duckdb').stat().st_size if (root/'catalog.duckdb').exists() else 0,
            'parquetBytes':sum(p.stat().st_size for p in (root/'events').rglob('*.parquet')),
            'indexBytes':usage(root/'search'),'rawBytes':usage(root/'raw'),'tempBytes':usage(root/'temp'),'stagedBytes':usage(root/'staged')}


def can_start(disk,budget,reserve,headroom):
    # Reserve is free space OUTSIDE the root budget. Headroom covers next raw,
    # DuckDB transaction/spills and optional one-file prefetch; not a hard OS quota.
    return disk['rootBytes']+headroom*GIB<=budget*GIB and disk['freeBytes']>=(reserve+headroom)*GIB


def state(db,root,manifest,target,complete,reason,processed,started):
    n,dated,eligible=db.execute('SELECT count(*),count(year),count(*) FILTER(WHERE eligible) FROM articles').fetchone()
    done=existing_prefix(db,manifest); all_done=done==manifest['expectedBatches']
    return {'stage':'baseline-growth','edition':manifest['edition'],'manifestSha256':manifest['sha256'],
            'targetRecords':target,'targetCompleteBaseline':complete,'records':n,'datedRecords':dated,'evidenceArticles':eligible,
            'completedBatches':done,'expectedBatches':manifest['expectedBatches'],'nextBatch':done+1 if not all_done else None,
            'baselineComplete':all_done,'goalReached':all_done if complete else n>=target,
            'revision':revision(db) if done else None,'sessionBatches':processed,'reason':reason,
            'disk':disk_snapshot(root),'elapsedSeconds':round(time.monotonic()-started,2),'peakRssMiB':rss_mib()}


def fetch_file(filename, raw, attempts=3):
    url=BASE+'/baseline/'+filename
    # Network errors are distinct from invalid bytes or an empty corpus.
    for attempt in range(attempts):
        try:
            return download_verified(url, raw)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            retry_after = None
            if isinstance(error, urllib.error.HTTPError):
                retry_after = error.headers.get('Retry-After')
                error.close()
            # HTTPError can carry an open response that worker processes cannot serialize.
            if retry_after or attempt + 1 == attempts:
                message = f'Unable to download {filename}: {error}'
                if retry_after:
                    message += f' (Retry-After: {retry_after})'
                raise RuntimeError(message) from error
            time.sleep(2 ** (attempt + 1))


def stage_file(filename,root):
    # Workers are isolated from DuckDB; only the parent commits catalog state.
    root=Path(root); t=time.monotonic()
    path,md5=fetch_file(filename,root/'raw')
    download_seconds=time.monotonic()-t; t=time.monotonic()
    parquet,sha,count=convert(path,root/'staged',md5)
    return path,md5,parquet,sha,count,download_seconds,time.monotonic()-t,rss_mib()


def promote_staged(root,parquet,path,md5):
    edition,batch=identity(path)
    folder=root/'events'/f'edition={edition}';folder.mkdir(parents=True,exist_ok=True)
    dest=folder/f'batch={batch:05}.parquet'
    if dest.exists():
        # A crash may have happened after promotion but before commit. Validate
        # identity against the verified source; remove only identical staging.
        checked,_,_=convert(path,root,md5)
        if digest(checked)!=digest(parquet):raise ValueError('Existing canonical Parquet differs from staged file')
        parquet.unlink()
    else:
        parquet.replace(dest)
    return dest


def run(root, *, edition, target=5_000_000, complete=False, max_files=8,
        max_minutes=30, budget=40., reserve=4., headroom=2., prefetch=False, stage_workers=0):
    root=Path(root).resolve(); root.mkdir(parents=True,exist_ok=True)
    if not (2000<=edition<=2099 and target>=1 and max_files>=1 and max_minutes>0 and reserve>=2 and headroom>=.5 and budget>headroom and 0<=stage_workers<=4 and not (prefetch and stage_workers) and headroom>=.5*stage_workers):
        raise ValueError('Invalid goal/resource limits')
    # The read/write DuckDB file lock also prevents a parallel legacy writer/API.
    with (root/'scale.lock').open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError as e:raise RuntimeError('Another scale session is active') from e
        with connect(root) as db:
            manifest=baseline_manifest(listing('baseline'),edition)
            done=pin_manifest(root,db,manifest)
            start=time.monotonic(); processed=0
            out=state(db,root,manifest,target,complete,'ready',processed,start)
            atomic_json(root/STATUS,out); print(json.dumps(out),flush=True)
            pool=ProcessPoolExecutor(max_workers=stage_workers,mp_context=get_context('spawn')) if stage_workers else ThreadPoolExecutor(max_workers=1) if prefetch else None
            pending=None;jobs={}
            def fill():
                # At most stage_workers outstanding XML/Parquet conversions.
                # Never queue outside the session's batch limit; future staged
                # files remain outside the authoritative events directory.
                if not stage_workers:return
                end=min(len(manifest['files']),done+stage_workers,done+max_files-processed)
                for i in range(done,end):
                    if i not in jobs and can_start(disk_snapshot(root),budget,reserve,headroom):
                        jobs[i]=pool.submit(stage_file,manifest['files'][i],root)
            try:
                while True:
                    if out['goalReached']:reason='target-reached';break
                    if out['baselineComplete']:reason='baseline-exhausted';break
                    if processed>=max_files:reason='session-file-limit';break
                    if time.monotonic()-start>=60*max_minutes:reason='session-time-limit';break
                    if not can_start(disk_snapshot(root),budget,reserve,headroom):reason='disk-guard';break
                    # next file always follows the committed prefix; never skip.
                    filename=manifest['files'][done]
                    t0=time.monotonic()
                    worker_rss=None
                    if stage_workers:
                        fill()
                        if done not in jobs:reason='disk-guard-before-staging';break
                        path,md5,staged,sha,count,download_seconds,convert_seconds,worker_rss=jobs.pop(done).result()
                        if path.name!=filename:raise RuntimeError('Staging order mismatch')
                        if not can_start(disk_snapshot(root),budget,reserve,headroom):reason='disk-guard-after-staging';break
                        p=promote_staged(root,staged,path,md5)
                    else:
                        if pending:
                            path,md5=pending.result();pending=None
                            if path.name!=filename:raise RuntimeError('Prefetch order mismatch')
                        else:path,md5=fetch_file(filename,root/'raw')
                        download_seconds=time.monotonic()-t0
                        if not can_start(disk_snapshot(root),budget,reserve,headroom):reason='disk-guard-after-download';break
                        # Prefetch only one extra file; never commit it out of order.
                        if pool and done+1<len(manifest['files']) and processed+1<max_files and (complete or out['records']+30_000<target):
                            pending=pool.submit(fetch_file,manifest['files'][done+1],root/'raw')
                        t0=time.monotonic()
                        e,b=identity(path)
                        candidate=root/'staged'/'events'/f'edition={e}'/f'batch={b:05}.parquet'
                        if candidate.exists():
                            staged,sha,count=convert(path,root/'staged',md5)
                            p=promote_staged(root,staged,path,md5)
                        else:p,sha,count=convert(path,root,md5)
                        convert_seconds=time.monotonic()-t0
                    t0=time.monotonic()
                    seq=identity(path)[1]
                    if seq!=done+1:raise RuntimeError('Unexpected source sequence')
                    result=apply_batch(db,p,edition-2000,seq,'baseline',sha,md5,count)
                    if result!='imported':raise RuntimeError('Unexpected import result')
                    apply_seconds=time.monotonic()-t0
                    # Only remove verified source XML after transaction committed.
                    path.unlink()
                    done+=1;processed+=1
                    out=state(db,root,manifest,target,complete,'batch-committed',processed,start)
                    batch={'batch':seq,'events':count,'parquetBytes':p.stat().st_size,
                           'downloadSeconds':round(download_seconds,3),'convertSeconds':round(convert_seconds,3),
                           'applySeconds':round(apply_seconds,3),'stageWorkers':stage_workers,'stageWorkerPeakRssMiB':worker_rss,**out}
                    atomic_json(root/STATUS,batch);print(json.dumps(batch),flush=True)
            except BaseException as e:
                # Preserve the committed prefix and original exception; don't equate error with zero results.
                if pool:pool.shutdown(wait=True,cancel_futures=True);pool=None
                out=state(db,root,manifest,target,complete,'interrupted' if isinstance(e,KeyboardInterrupt) else 'error',processed,start)
                out['errorType']=type(e).__name__;atomic_json(root/STATUS,out)
                raise
            finally:
                if pool:pool.shutdown(wait=True,cancel_futures=True)
            out=state(db,root,manifest,target,complete,reason,processed,start)
            atomic_json(root/STATUS,out);print(json.dumps(out),flush=True)
            return out


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root',type=Path,required=True)
    p.add_argument('--edition',type=int,default=2026)
    goal=p.add_mutually_exclusive_group()
    goal.add_argument('--target-records',type=int,default=5_000_000)
    goal.add_argument('--complete-baseline',action='store_true')
    p.add_argument('--max-files',type=int,default=8)
    p.add_argument('--max-minutes',type=float,default=30)
    p.add_argument('--disk-budget-gib',type=float,default=40)
    p.add_argument('--free-reserve-gib',type=float,default=4)
    p.add_argument('--batch-headroom-gib',type=float,default=2)
    p.add_argument('--prefetch',action='store_true')
    p.add_argument('--stage-workers',type=int,default=0,help='Optional executor/server parallel verified staging (1–4); default 0 for laptop')
    p.add_argument('--status',action='store_true')
    a=p.parse_args()
    if a.status:
        with connect(a.root,readonly=True) as db:
            manifest=json.loads((a.root/MANIFEST).read_text())
            print(json.dumps(state(db,a.root,manifest,a.target_records,a.complete_baseline,'status',0,time.monotonic()),indent=2))
        return
    run(a.root,edition=a.edition,target=a.target_records,complete=a.complete_baseline,max_files=a.max_files,
        max_minutes=a.max_minutes,budget=a.disk_budget_gib,reserve=a.free_reserve_gib,headroom=a.batch_headroom_gib,prefetch=a.prefetch,stage_workers=a.stage_workers)

if __name__=='__main__':main()
