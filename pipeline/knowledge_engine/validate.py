"""Reproducible operational audit; report counts and timings, never article content."""
from __future__ import annotations
import argparse
import json
import resource
import sys
import time
from pathlib import Path
from .store import connect,metadata
from .queries import graph,articles,evidence,bridges,overview,neighbors,vocabulary

def audit(db,root,vocab,layout):
    cat=metadata(db)
    values={}
    def measured(name,fn):
        at=time.perf_counter();result=fn()
        values[name]=round(time.perf_counter()-at,3);return result
    records,unique=db.execute("SELECT count(*),count(DISTINCT pmid) FROM articles").fetchone()
    postings,dated,eligible_postings=db.execute("SELECT count(*),count(*) FILTER(WHERE year IS NOT NULL),count(*) FILTER(WHERE eligible) FROM article_mesh").fetchone()
    node_sum,node_ev=db.execute("SELECT coalesce(sum(weight),0),coalesce(sum(evidence),0) FROM node_year").fetchone()
    expected_pairs,expected_ev=db.execute("""SELECT coalesce(sum(n*(n-1)/2),0)::BIGINT,
      coalesce(sum(CASE WHEN eligible THEN n*(n-1)/2 ELSE 0 END),0)::BIGINT FROM
      (SELECT pmid,eligible,count(*) n FROM article_mesh WHERE year IS NOT NULL GROUP BY pmid,eligible)""").fetchone()
    pair_sum,pair_ev=db.execute("SELECT coalesce(sum(weight),0),coalesce(sum(evidence),0) FROM pair_year").fetchone()
    assert records==unique and (dated,eligible_postings)==(node_sum,node_ev) and (expected_pairs,expected_ev)==(pair_sum,pair_ev)
    assert not db.execute("SELECT 1 FROM pair_year WHERE weight<=0 OR evidence<0 OR evidence>weight LIMIT 1").fetchone()
    pair_rows=db.execute("SELECT count(*) FROM pair_year").fetchone()[0]
    period={"start":cat["start"],"end":cat["end"]}
    g=measured("graph",lambda:graph(db,period,cat,vocab,layout))
    mid=g["nodes"][0]["id"]
    article=measured("articles",lambda:articles(db,{**period,"meshIds":[mid]},cat,vocab))
    neighbor=measured("neighbors",lambda:neighbors(db,{**period,"meshId":mid},cat,vocab))
    over=measured("overview",lambda:overview(db,period,cat,vocab))
    # Deliberately pick a highly-supported pair for positive operational smoke test,
    # not an unbiased scientific benchmark.
    desc,_=vocabulary(vocab)
    pair=next((r for r in db.execute("""SELECT a,b,sum(evidence) w FROM pair_year
      GROUP BY a,b ORDER BY w DESC,a,b LIMIT 100""").fetchall() if r[0] in desc and r[1] in desc),None)
    query=None;bridge=None
    if pair:
        a,b,_=pair
        q={"terms":[a,b],"kind":"pair","cutoff":cat["end"],"limit":5}
        ps=measured("evidence",lambda:evidence(db,q,cat,vocab))
        assert all(p["year"]<=cat["end"] and len(p["abstract"].strip())>=80 for p in ps["papers"])
        br=measured("bridges",lambda:bridges(db,{"a":a,"c":b,"cutoff":cat["end"]},cat,vocab))
        query={"ids":[a,b],"returned":len(ps["papers"]),"cutoff":cat["end"]}
        bridge={"plans":len(br["plans"]),"directCooccurrence":br["directCooccurrence"],
                "floorPassed":all(min(map(len,p["arms"]))>=2 and len(set(p["arms"][0]+p["arms"][1]))>=3 for p in br["plans"])}
    raw=json.dumps(g,ensure_ascii=False,separators=(",",":")).encode()
    batch_cursor=db.execute("SELECT * FROM imports ORDER BY edition,batch")
    batch_cols=[c[0] for c in batch_cursor.description]
    batches=[dict(zip(batch_cols,r)) for r in batch_cursor.fetchall()]
    return {"catalog":cat,"sourceBatches":batches,"invariants":{"uniquePmids":unique,"articleMesh":postings,"datedPostings":dated,
        "eligiblePostings":eligible_postings,"annualPairRows":pair_rows,"pairEvents":pair_sum,"eligiblePairEvents":pair_ev,
        "totalsMatched":True},"apiSmoke":{"graphNodes":len(g["nodes"]),"graphEdges":len(g["edges"]),"graphJsonBytes":len(raw),
        "articlePage":len(article["items"]),"neighborRows":len(neighbor["items"]),"overviewAreas":len(over["items"]),
        "evidence":query,"bridges":bridge,"seconds":values},
        "disk":{"duckdbBytes":(root/"catalog.duckdb").stat().st_size,
                "parquetBytes":sum(p.stat().st_size for p in (root/"events").rglob("*.parquet"))},
        "peakRssMiB":round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/(1024**2 if sys.platform=="darwin" else 1024),1),
        "note":"Operational smoke test, not representative scientific benchmark; timings from this machine, not MacBook."}

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root",type=Path,default=Path("pipeline/data/knowledge-engine"))
    ap.add_argument("--out",type=Path)
    ap.add_argument("--vocab",default="public/data/mesh-vocabulary.json.gz")
    ap.add_argument("--layout",default="public/data/graph-2018.json")
    a=ap.parse_args()
    with connect(a.root,readonly=True) as db:
        result=audit(db,a.root,a.vocab,a.layout)
    s=json.dumps(result,indent=2,ensure_ascii=False)
    if a.out:a.out.write_text(s+"\n",encoding="utf-8")
    print(s)
if __name__=="__main__":main()
