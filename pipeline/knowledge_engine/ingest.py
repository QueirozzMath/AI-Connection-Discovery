"""Explicit bounded ingestion. Run from repo root: python -m pipeline.knowledge_engine.ingest."""
from __future__ import annotations
import argparse
from pathlib import Path
import json
import re
import shutil
import sys
import resource
import time
import urllib.request

from .store import apply_batch, connect, convert, identity, metadata
from pipeline.pubmed_bulk import download

BASE="https://ftp.ncbi.nlm.nih.gov/pubmed"
def listing(kind):
    with urllib.request.urlopen(f"{BASE}/{kind}/", timeout=60) as r:
        txt=r.read().decode()
    return sorted(set(re.findall(r'href="(pubmed\d{2}n\d+\.xml\.gz)"',txt)))

def usage(path):
    return sum(p.stat().st_size for p in path.rglob("*") if p.is_file())

def check_space(root, cap):
    # Reserve 2 GB of free disk and 512 MB of estimated headroom per next batch.
    if shutil.disk_usage(root).free < 2*1024**3 or usage(root)+512*1024**2 > cap*1024**3:
        raise RuntimeError("Disk safety threshold reached; increase budget or move data to SSD")

def parse_md5(path):
    m=re.search(r"\b[0-9a-fA-F]{32}\b",path.read_text())
    if not m: raise ValueError("Missing MD5 in official sidecar")
    return m[0].lower()

def ingest_file(db, root, source, md5, kind, allow_gaps):
    edition,batch=identity(source)
    at=time.monotonic()
    p,sha,count=convert(source,root,md5)
    status=apply_batch(db,p,edition,batch,kind,sha,md5,count,allow_gaps)
    print(json.dumps({"batch":batch,"edition":edition,"status":status,"events":count,
                      "parquetBytes":p.stat().st_size,"seconds":round(time.monotonic()-at,2),
                      "peakRssMiB":round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/(1024**2 if sys.platform=="darwin" else 1024),1)}),flush=True)

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root",type=Path,default=Path("pipeline/data/knowledge-engine"))
    ap.add_argument("--file",type=Path,action="append",default=[],help="Local XML.gz with official .md5 sidecar")
    ap.add_argument("--sync",choices=["baseline","updates"])
    ap.add_argument("--start-batch",type=int,default=1)
    ap.add_argument("--max-files",type=int,default=4)
    ap.add_argument("--disk-budget-gb",type=float,default=40)
    ap.add_argument("--allow-gaps",action="store_true",help="Explicit partial sample, cannot backfill lower batches")
    ap.add_argument("--local-kind",choices=["baseline","update"],default="baseline")
    ap.add_argument("--keep-xml",action="store_true")
    ap.add_argument("--status",action="store_true")
    args=ap.parse_args()
    if args.sync=="updates" and args.allow_gaps:
        ap.error("Daily updates must be contiguous")
    if args.max_files<1 or args.disk_budget_gb<1 or args.start_batch<1:
        ap.error("Positive limits required")
    root=args.root.resolve()
    root.mkdir(parents=True,exist_ok=True)
    with connect(root) as db:
        if args.status:
            print(json.dumps(metadata(db),indent=2));return
        for source in sorted(args.file):
            check_space(root,args.disk_budget_gb)
            ingest_file(db,root,source,parse_md5(Path(str(source)+".md5")),args.local_kind,args.allow_gaps)
        if args.sync:
            files=listing("baseline")
            if not files: raise RuntimeError("Official baseline manifest unavailable")
            edition,batch=identity(Path(files[-1]))
            if any(identity(Path(f))[0]!=edition for f in files): raise ValueError("Mixed official editions")
            if [identity(Path(f))[1] for f in files]!=list(range(1,batch+1)): raise ValueError("Baseline listing is not contiguous")
            existing=db.execute("SELECT DISTINCT edition FROM imports").fetchall()
            if existing and existing!=[(edition,)]: raise ValueError("New NLM edition requires a new root")
            db.execute("INSERT INTO settings VALUES ('baseline_expected',?) ON CONFLICT DO UPDATE SET value=excluded.value",[str(batch)])
            if args.sync=="updates":
                if not metadata(db)["baselineComplete"]: raise ValueError("Complete baseline before applying daily updates")
                files=[f for f in listing("updatefiles") if identity(Path(f))[0]==edition and identity(Path(f))[1]>batch]
            done={r[0] for r in db.execute("SELECT batch FROM imports WHERE edition=?",[edition]).fetchall()}
            todo=[f for f in files if identity(Path(f))[1]>=args.start_batch and identity(Path(f))[1] not in done][:args.max_files]
            # Download verified official bytes one batch at a time; fail rather than skip on errors.
            for f in todo:
                previous=max(done) if done else 0
                seq=identity(Path(f))[1]
                if seq<=previous or (seq!=previous+1 and not args.allow_gaps):
                    raise ValueError("Invalid batch order; use a fresh root or explicit partial sample")
                check_space(root,args.disk_budget_gb)
                kind="baseline" if args.sync=="baseline" else "update"
                directory="baseline" if kind=="baseline" else "updatefiles"
                url=f"{BASE}/{directory}/{f}"
                path=download(url,root/"raw")
                with urllib.request.urlopen(url+".md5",timeout=60) as response:
                    match=re.search(r"\b[0-9a-fA-F]{32}\b",response.read().decode())
                if not match: raise ValueError("Official MD5 unavailable")
                ingest_file(db,root,path,match[0].lower(),kind,args.allow_gaps)
                done.add(seq)
                if not args.keep_xml: path.unlink()
        if not args.file and not args.sync: ap.error("Specify --file, --sync or --status")
        print(json.dumps(metadata(db),indent=2))
if __name__=="__main__":
    main()
