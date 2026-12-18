"""Bounded integrity/scale gate for a frozen contiguous baseline and sealed search index."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import time
import sys
import pyarrow.parquet as pq
import numpy as np

from .scale import MANIFEST, existing_prefix, disk_snapshot, rss_mib
from .store import connect, digest, metadata
from .search_index import SearchIndex, index_path, IndexUnavailable


def invariant(ok,message):
    if not ok:raise ValueError(message)


def progress(stage,**fields):
    # Keep stdout machine-readable; progress for long audits goes to stderr.
    print(json.dumps({'stage':stage,**fields},ensure_ascii=False),file=sys.stderr,flush=True)


def verify_events(db,root,manifest):
    imports=db.execute('SELECT edition,batch,source_sha256,source_md5,events,parquet_sha256 FROM imports ORDER BY batch').fetchall()
    paths=set()
    total=0
    for edition,batch,sha,md5,count,psha in imports:
        p=root/'events'/f'edition={edition}'/f'batch={batch:05}.parquet'
        paths.add(p)
        m=pq.read_metadata(p)
        h=m.schema.to_arrow_schema().metadata
        invariant(m.num_rows==count and h.get(b'source_sha256')==sha.encode() and h.get(b'source_md5')==md5.encode()
                  and digest(p)==psha,f'Parquet identity mismatch in batch {batch}')
        total+=count
        if len(paths)%50==0 or len(paths)==len(imports):
            progress('audit-events',verified=len(paths),total=len(imports))
    return {'verifiedBatches':len(paths),'eventRows':total,
            'sourceBatches':[{'edition':e+2000,'batch':b,'sourceSha256':sha,'officialMd5':md5,'events':n,'parquetSha256':psha} for e,b,sha,md5,n,psha in imports],
            'uncommittedParquets':len(set((root/'events').rglob('*.parquet'))-paths)}


def bounded_counts(db,span=50_000):
    if not 100<=span<=250_000:raise ValueError('PMID-window size outside bounded range')
    lo,hi,expected=db.execute('SELECT min(pmid),max(pmid),count(*) FROM articles').fetchone()
    invariant(expected>0 and lo>0,'No valid articles')
    totals={'records':0,'uniquePmids':0,'postings':0,'datedPostings':0,'eligiblePostings':0,
            'pairEvents':0,'eligiblePairEvents':0,'windows':0}
    while lo<=hi:
        end=min(hi,lo+span-1)
        n,u=db.execute('SELECT count(*),count(DISTINCT pmid) FROM articles WHERE pmid BETWEEN ? AND ?',[lo,end]).fetchone()
        invariant(n==u,'Duplicate article PMID')
        bad=db.execute('''SELECT count(*) FROM article_mesh m LEFT JOIN
            (SELECT pmid,year,eligible FROM articles WHERE pmid BETWEEN ? AND ?) a ON m.pmid=a.pmid
            WHERE m.pmid BETWEEN ? AND ? AND (a.pmid IS NULL OR m.year IS DISTINCT FROM a.year OR m.eligible IS DISTINCT FROM a.eligible)''',[lo,end,lo,end]).fetchone()[0]
        invariant(bad==0,'Orphan or inconsistent MeSH posting')
        vals=db.execute('''SELECT coalesce(sum(n),0),coalesce(sum(CASE WHEN year IS NOT NULL THEN n ELSE 0 END),0),
            coalesce(sum(CASE WHEN eligible THEN n ELSE 0 END),0),
            coalesce(sum(CASE WHEN year IS NOT NULL THEN n*(n-1)//2 ELSE 0 END),0),
            coalesce(sum(CASE WHEN eligible AND year IS NOT NULL THEN n*(n-1)//2 ELSE 0 END),0),
            coalesce(sum(n-unique_mesh),0) FROM
            (SELECT pmid,year,eligible,count(*) n,count(DISTINCT mesh_id) unique_mesh
            FROM article_mesh WHERE pmid BETWEEN ? AND ? GROUP BY pmid,year,eligible)''',[lo,end]).fetchone()
        invariant(vals[-1]==0,'Duplicate descriptor posting')
        totals['records']+=n;totals['uniquePmids']+=u;totals['windows']+=1
        for k,v in zip(('postings','datedPostings','eligiblePostings','pairEvents','eligiblePairEvents'),vals):totals[k]+=int(v)
        if totals['windows']%20==0 or end==hi:
            progress('audit-catalog',records=totals['records'],total=expected,windows=totals['windows'])
        if end==hi:break
        # Keyset skip empty PMID ranges; gaps need no materialization.
        lo=db.execute('SELECT min(pmid) FROM articles WHERE pmid>?',[end]).fetchone()[0]
        if lo is None:break
    invariant(totals['records']==expected,'Article population mismatch')
    invariant(totals['postings']==db.execute('SELECT count(*) FROM article_mesh').fetchone()[0],'Orphan postings outside occupied ranges')
    node=db.execute('SELECT coalesce(sum(weight),0),coalesce(sum(evidence),0) FROM node_year').fetchone()
    pair=db.execute('SELECT coalesce(sum(weight),0),coalesce(sum(evidence),0) FROM pair_year').fetchone()
    invariant(node==(totals['datedPostings'],totals['eligiblePostings']),'Node totals mismatch')
    invariant(pair==(totals['pairEvents'],totals['eligiblePairEvents']),'Pair totals mismatch')
    for table in ('node_year','pair_year'):
        invariant(not db.execute(f'SELECT 1 FROM {table} WHERE weight<=0 OR evidence<0 OR evidence>weight LIMIT 1').fetchone(),
                  f'Invalid weights in {table}')
    return totals


def verify_index_population(db,idx,cutoff,expected,window=50_000):
    # Compare exact eligible PMID population (not just count) in bounded pages.
    # The FTS rowid stream is independent of the vector PMID array.
    written=0;last=0
    cursor=idx.fts.execute('SELECT rowid FROM docs ORDER BY rowid')
    while written<expected:
        ids=np.asarray(db.execute("""SELECT pmid FROM articles
            WHERE eligible AND year<=? AND pmid>? ORDER BY pmid LIMIT ?""",
            [cutoff,last,window]).fetchnumpy()['pmid'],dtype=np.int64)
        end=written+len(ids)
        invariant(len(ids)>0 and end<=expected,'Invalid eligible PMID range')
        invariant(np.array_equal(ids,idx.ids[written:end]),'Indexed PMID population mismatch')
        fts_ids=np.asarray([r[0] for r in cursor.fetchmany(len(ids))],dtype=np.int64)
        invariant(np.array_equal(ids,fts_ids),'FTS rowid population mismatch')
        last=int(ids[-1]);written=end
        if written%500_000==0 or written==expected:
            progress('audit-index',documents=written,total=expected)
    invariant(cursor.fetchone() is None and written==expected,'Excess or missing indexed PMIDs')


def gate(root,target=5_000_000,complete=False,cutoff=None,span=50_000):
    root=Path(root).resolve(); t=time.monotonic()
    with connect(root,readonly=True) as db:
        manifest=json.loads((root/MANIFEST).read_text())
        existing_prefix(db,manifest)
        cat=metadata(db)
        events=verify_events(db,root,manifest)
        counts=bounded_counts(db,span)
        invariant(counts['records']==cat['records'],'Catalog count mismatch')
        cutoff=cat['end'] if cutoff is None else cutoff
        if cutoff>cat['end']:raise ValueError('Cutoff after catalog end; specify actual cutoff')
        expected=db.execute('SELECT count(*) FROM articles WHERE eligible AND year<=?',[cutoff]).fetchone()[0]
        index={'ready':False,'cutoff':cutoff,'expectedDocuments':expected}
        path=index_path(root,cat,cutoff)
        if path.exists():
            try:
                with SearchIndex(path,cat,cutoff) as idx:
                    invariant(idx.manifest['documents']==expected,'Incorrect index document count')
                    for name in ('fts.sqlite','model.npz','pmids.npy','vectors.npy'):
                        invariant(digest(path/name)==idx.manifest['files'][name]['sha256'],f'Index digest mismatch: {name}')
                    invariant(idx.fts.execute('SELECT count(*) FROM docs').fetchone()[0]==expected,'FTS count mismatch')
                    verify_index_population(db,idx,cutoff,expected)
                    index.update(ready=True,documents=expected,exactPmidPopulationVerified=True,manifest=idx.manifest)
            except IndexUnavailable as e:
                index['error']=str(e)
        reached=cat['baselineComplete'] if complete else cat['records']>=target
        return {'catalog':cat,'events':events,'integrity':counts,'integrityPassed':True,
                'targetRecords':None if complete else target,'targetFullBaseline':complete,'targetReached':reached,
                'index':index,'gatePassed':reached and index['ready'] and events['uncommittedParquets']==0,
                'disk':disk_snapshot(root),'seconds':round(time.monotonic()-t,3),'peakRssMiB':rss_mib(),
                'note':'Operational integrity only, not scientific validation; count and aggregate invariants, not every edge compared independently.'}


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,required=True)
    p.add_argument('--target-records',type=int,default=5_000_000);p.add_argument('--complete-baseline',action='store_true')
    p.add_argument('--cutoff',type=int);p.add_argument('--pmid-window',type=int,default=50_000)
    p.add_argument('--out',type=Path);p.add_argument('--strict',action='store_true')
    a=p.parse_args()
    if a.target_records<1:p.error('Positive target required')
    report=gate(a.root,a.target_records,a.complete_baseline,a.cutoff,a.pmid_window);raw=json.dumps(report,indent=2,ensure_ascii=False)+'\n'
    if a.out:a.out.write_text(raw)
    print(raw,end='')
    if a.strict and not report['gatePassed']:raise SystemExit(2)

if __name__=='__main__':main()
