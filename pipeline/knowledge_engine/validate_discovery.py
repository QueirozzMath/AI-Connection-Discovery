"""Freeze paths from a pinned cutoff, then assess subsequent coindexing (not hypothesis validity)."""
import argparse
import json
from pathlib import Path
from time import perf_counter
from .store import connect, metadata
from .discovery import concepts, discover, validate_plan
from .search_index import index_path

ANCHORS = ['Oxidative Stress','Mitochondria','Microbiota']
CUTOFF = 2023
VOCAB = 'public/data/mesh-vocabulary.json.gz'

def audit(root):
    with connect(root, readonly=True) as db:
        cat = metadata(db)
        cutoff = CUTOFF
        manifest = json.loads((index_path(root,cat,cutoff)/'manifest.json').read_text())
        cases=[]; discoveries=[]
        for label in ANCHORS:
            term = concepts(db,{'query':label,'cutoff':cutoff,'limit':1},cat,VOCAB)['items'][0]
            start=perf_counter()
            discovery=discover(db,{'a':term['id'],'cutoff':cutoff,'limit':8,'maxHops':4,
                'revision':cat['revision'],'novelOnly':True},cat,VOCAB)
            discovery['seconds']=round(perf_counter()-start,4)
            discoveries.append(discovery)
            if not discovery['candidates']:continue
            # First candidate by predefined score, no future data used in selection.
            candidate=discovery['candidates'][0];plan=candidate['plans'][0]
            validate_plan(db,{'path':[n['id'] for n in plan['nodes']], 'cutoff':cutoff,
                'revision':cat['revision'],'novelOnly':True},cat,VOCAB)
            cases.append({'id':term['id'],'a':term['label'],'c':candidate['target']['label'],
                'cutoff':cutoff,'plans':[plan],'planRevision':cat['revision']})
        # Freeze all selected paths before querying year > cutoff.
        if len(cases)!=len(ANCHORS):raise RuntimeError('Missing predeclared anchor candidate')
        heldout=[]
        for d in discoveries:
            pairs=[]
            for c in d['candidates']:
                a,b=sorted((d['anchor']['id'],c['target']['id']))
                count=db.execute('SELECT coalesce(sum(evidence),0) FROM pair_year WHERE year=? AND a=? AND b=?',
                    [cutoff+1,a,b]).fetchone()[0]
                pairs.append({'target':c['target']['id'],'eligibleCoindexes':int(count)})
            heldout.append({'anchor':d['anchor']['id'],'pairs':pairs})
        return {'revision':cat['revision'],'catalog':cat,'cutoff':cutoff,'index':manifest,
                'design':'three predeclared anchors, top candidate per anchor; partial current-record corpus',
                'cases':cases,'discoveries':discoveries,'heldout':heldout}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True);a=p.parse_args()
    a.out.write_text(json.dumps(audit(a.root),ensure_ascii=False,indent=2)+'\n')
