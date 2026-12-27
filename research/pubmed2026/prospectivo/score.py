"""Input CSV sorted by PMID with columns pmid,mesh. Use only eligible records."""
from itertools import groupby
import csv,sys
import numpy as np
from collections import defaultdict

def score(predictions,articles):
    lists=defaultdict(list)
    for row in csv.DictReader(predictions):
        lists[row['query']].append((row['H'],row['S'],row['count']))
    hits=defaultdict(set)
    last=0
    for pmid,rows in groupby(csv.DictReader(articles),lambda r:int(r['pmid'])):
        assert pmid>last
        last=pmid
        terms={r['mesh'] for r in rows}
        for a in terms.intersection(lists):
            hits[a].update(terms-{a})
    return np.array([[[b in hits[a],c in hits[a],d in hits[a]] for b,c,d in lists[a]] for a in sorted(lists)])

if __name__=='__main__':
    with open('predictions.csv') as p,open(sys.argv[1]) as x:
        values=score(p,x)
    assert values.shape==(512,100,3)
    d=np.diff(values[:,:,:2].mean(1),axis=1).ravel()
    rng=np.random.default_rng(20270101)
    print('H, S, count',values.mean((0,1)),'delta',d.mean(),'CI',np.quantile(rng.choice(d,(10000,len(d))).mean(1),[.025,.975]))
