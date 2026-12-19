"""Operational search benchmark with fixed, text-only queries and a weak MeSH relevance proxy.

Not a gold relevance dataset, not a novelty test, and not an independent biological validation.
The input terms are fixed before the million-record build, and the held-out labels are not
features of the lexical or LSA index. Corpus and labels are current-record snapshots.
"""
from __future__ import annotations
import argparse
import json
import math
from pathlib import Path
import statistics
import time
from .store import connect, metadata, digest
from .search_index import SearchIndex, index_path, rss_mib, load_papers
from .retrieval import Retrieval
from .queries import normal, vocabulary, evidence as scan_evidence

QUERIES=['Alzheimer disease','Diabetes mellitus, type 2','Oxidative stress','Mitochondria',
         'Inflammation','Microbiota','Machine learning','COVID-19','Hypertension','Depression',
         'Breast neoplasms','Obesity','Sleep','Parkinson disease','Apoptosis','Exercise']
PAIRS=[['Oxidative stress','Mitochondria'],['Diabetes mellitus, type 2','Obesity'],['Microbiota','Inflammation']]
MODES=('lexical','semantic','hybrid')
K=20


def metrics(ids,relevant,total,k=K):
    matches=[int(p in relevant) for p in ids[:k]];hits=sum(matches)
    dcg=sum(v/math.log2(i+2) for i,v in enumerate(matches))
    ideal=sum(1/math.log2(i+2) for i in range(min(k,total)))
    return {'returned':len(ids),'hits':hits,'precisionAt20':hits/k,'recallAt20':hits/total if total else None,
            'ndcgAt20':dcg/ideal if ideal else None}


def measure(fn):
    start=time.perf_counter();result=fn();return result,round(time.perf_counter()-start,4)


def gate(paper,terms,desc,aliases):
    mesh={h['id'] for h in paper['mesh']};hay=' '+normal((paper['title'] or '')+' '+paper['abstract'])+' '
    for term in terms:
        norm=normal(term);mids=sorted(aliases.get(norm,set()))
        variants=list(dict.fromkeys([norm]+[normal(desc[m][1]) for m in mids if m in desc]))[:8]
        if not (mesh.intersection(mids) or any(' '+x+' ' in hay for x in variants if x)):return False
    return True


def audit(root,db,catalog,cutoff,vocab,skip_scan=False):
    desc,aliases=vocabulary(vocab);path=index_path(root,catalog,cutoff)
    rows=[];pairs=[]
    with SearchIndex(path,catalog,cutoff) as idx:
        manifest=idx.manifest;effective=manifest['cutoff']
        # Explicit integrity audit before serving measurements; no runtime full-file hashing on each query.
        for name,entry in manifest['files'].items():
            if digest(path/name)!=entry['sha256']:raise RuntimeError('Index checksum mismatch')
        n=db.execute('SELECT count(*) FROM articles WHERE eligible AND year<=?',[effective]).fetchone()[0]
        if n!=manifest['documents'] or idx.fts.execute('SELECT count(*) FROM docs').fetchone()[0]!=n:
            raise RuntimeError('Indexed count mismatch')
        for query in QUERIES:
            mids=sorted(aliases.get(normal(query),set()))
            if len(mids)!=1:
                rows.append({'query':query,'status':'ambiguous-or-missing-label'});continue
            mid=mids[0]
            total=db.execute('SELECT count(*) FROM article_mesh WHERE mesh_id=? AND eligible AND year<=?',[mid,effective]).fetchone()[0]
            if total<1:
                rows.append({'query':query,'meshId':mid,'status':'no-positive-labels'});continue
            result={'query':query,'meshId':mid,'eligibleMeSHPositives':total,'modes':{}}
            for mode in MODES:
                ids,seconds=measure(lambda: idx.search(query,mode,K))
                relevant={r[0] for r in db.execute('SELECT pmid FROM article_mesh WHERE mesh_id=? AND eligible AND year<=? AND pmid IN (SELECT unnest(?::BIGINT[]))',[mid,effective,ids]).fetchall()} if ids else set()
                # Time includes full search/ranking, excludes proxy labels and validation.
                result['modes'][mode]={**metrics(ids,relevant,total),'searchSeconds':seconds}
            rows.append(result)
        for terms in PAIRS:
            data={'terms':terms,'kind':'pair','cutoff':effective,'limit':5}
            result={'terms':terms,'modes':{}}
            if not skip_scan:
                out,t=measure(lambda:scan_evidence(db,data,catalog,vocab));result['modes']['scan']={'seconds':t,'returned':len(out['papers']),'gatesPassed':all(gate(p,terms,desc,aliases) for p in out['papers'])}
            for mode in ('lexical','hybrid'):
                def retrieve():return load_papers(db,idx.anchored(data,vocab,mode),vocab,effective)
                papers,t=measure(retrieve)
                result['modes'][mode]={'seconds':t,'returned':len(papers),'gatesPassed':all(gate(p,terms,desc,aliases) and p['year']<=effective for p in papers)}
            pairs.append(result)
    evaluated=[r for r in rows if 'modes' in r]
    summary={}
    for mode in MODES:
        if evaluated:
            vals=[r['modes'][mode] for r in evaluated]
            summary[mode]={'meanPrecisionAt20':round(statistics.mean(x['precisionAt20'] for x in vals),4),
                           'meanNdcgAt20':round(statistics.mean(x['ndcgAt20'] for x in vals),4),
                           'medianSearchSeconds':round(statistics.median(x['searchSeconds'] for x in vals),4)}
    return {'catalog':catalog,'manifest':manifest,'queriesPlanned':len(QUERIES),'queriesEvaluated':len(evaluated),
            'queryDetails':rows,'textOnlyProxy':summary,'anchoredEvidence':pairs,'indexBytes':sum(v['bytes'] for v in manifest['files'].values()),
            'peakRssMiB':rss_mib(),'integrity':{'documentCountsMatch':True,'sha256Verified':True},
            'limitations':'MeSH coindexing is an incomplete proxy; fixed convenience queries, not adjudicated relevance, hypothesis novelty, or causal evidence. Timings on Linux, not MacBook.'}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--cutoff',type=int)
    p.add_argument('--vocab',default='public/data/mesh-vocabulary.json.gz')
    p.add_argument('--skip-scan',action='store_true')
    a=p.parse_args()
    with connect(a.root,readonly=True) as db:
        cat=metadata(db);result=audit(a.root,db,cat,a.cutoff if a.cutoff is not None else cat['end'],a.vocab,a.skip_scan)
    a.out.write_text(json.dumps(result,indent=2,ensure_ascii=False)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='queryDetails'},indent=2,ensure_ascii=False))

if __name__=='__main__':main()
