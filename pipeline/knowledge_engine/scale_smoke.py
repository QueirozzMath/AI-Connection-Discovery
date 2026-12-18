"""Fixed operational probes on a frozen enlarged corpus (not scientific evaluation)."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import statistics
import time
from .store import connect, metadata
from .search_index import SearchIndex, index_path, load_papers, rss_mib
from .queries import graph
from .discovery import concepts, discover, validate_plan

QUERIES=('Mitochondria','Inflammation','Glucose metabolism')
ANCHORS=('Mitochondria','Inflammation')
VOCAB='public/data/mesh-vocabulary.json.gz'
LAYOUT='public/data/graph-2018.json'

def timed(fn):
    t=time.perf_counter();value=fn();return value,round(time.perf_counter()-t,4)

def smoke(root,graph_only=False):
    with connect(root,readonly=True) as db:
        cat=metadata(db);cutoff=cat['end']
        rows=[];summary={}
        if not graph_only:
            with SearchIndex(index_path(root,cat,cutoff),cat,cutoff) as idx:
                for q in QUERIES:
                    for mode in ('lexical','semantic','hybrid'):
                        for rep in range(2):
                            def query():
                                ids=idx.search(q,mode,10)
                                return load_papers(db,ids,VOCAB,cutoff)
                            papers,seconds=timed(query)
                            if any(p['year']>cutoff or len(p['abstract'].strip())<80 for p in papers):
                                raise RuntimeError('Ineligible search result')
                            rows.append({'query':q,'mode':mode,'rep':rep,'seconds':seconds,'returned':len(papers)})
            for mode in ('lexical','semantic','hybrid'):
                sec=[r['seconds'] for r in rows if r['mode']==mode]
                summary[mode]={'medianSeconds':round(statistics.median(sec),4),'maxSeconds':max(sec),'runs':len(sec)}
        g,seconds=timed(lambda:graph(db,{'start':cat['start'],'end':cutoff,'limit':1200},cat,VOCAB,LAYOUT))
        g_summary={'nodes':len(g['nodes']),'edges':len(g['edges']),'seconds':seconds}
        paths=[]
        for name in ANCHORS:
            resolved=concepts(db,{'query':name,'cutoff':cutoff,'limit':1,'revision':cat['revision']},cat,VOCAB)['items']
            if not resolved:
                paths.append({'anchor':name,'status':'no-eligible-descriptor'});continue
            r,t=timed(lambda:discover(db,{'a':resolved[0]['id'],'cutoff':cutoff,'revision':cat['revision'],'novelOnly':True},cat,VOCAB))
            item={'anchor':name,'status':r['status'],'seconds':t,'candidates':len(r['candidates'])}
            if r['candidates']:
                nodes=[n['id'] for n in r['candidates'][0]['plans'][0]['nodes']]
                v=validate_plan(db,{'path':nodes,'cutoff':cutoff,'revision':cat['revision'],'novelOnly':True},cat,VOCAB)
                if v['plan']!=r['candidates'][0]['plans'][0]:raise RuntimeError('Path revalidation mismatch')
                item.update(path=[n['label'] for n in v['plan']['nodes']],hops=v['plan']['hops'],
                    pairSupports=[e['support'] for e in v['plan']['edgeMetrics']],distinctPmids=v['plan']['distinctPmids'])
            paths.append(item)
        return {'catalog':cat,'searchMode':'not-tested' if graph_only else 'sealed-index',
                'search':rows,'searchSummary':summary,'graph':g_summary,'paths':paths,'peakRssMiB':rss_mib(),
                'note':'Fixed operational probes with two repetitions; search includes materializing abstracts, not LLM or human evaluation. Linux executor, not MacBook. Coindexing is not a validated hypothesis.'}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True);p.add_argument('--graph-only',action='store_true')
    a=p.parse_args();d=smoke(a.root,a.graph_only);a.out.write_text(json.dumps(d,indent=2,ensure_ascii=False)+'\n')
    print(json.dumps({'catalog':d['catalog'],'searchSummary':d['searchSummary'],'graph':d['graph'],'paths':d['paths']},ensure_ascii=False,indent=2))
