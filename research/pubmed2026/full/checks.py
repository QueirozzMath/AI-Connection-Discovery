"""Recompute AP independently with sklearn for one query per origin."""
from pathlib import Path
from metrics import *
from sklearn.metrics import average_precision_score
from hashlib import sha256
r=pd.read_csv('summary.csv')
b=pd.read_csv('manifest.csv')
assert len(b)==1779 and b.file.is_unique
V=pd.read_csv('coverage.txt',sep=' ').iloc[0]
assert V.live<=V.events-V.replacements
assert pd.read_csv('annual.csv').n.sum()==V.retained
p=pd.read_csv('case_pairs.csv')
assert (p.a<p.c).all() and not p.duplicated(['pmid','a','c']).any()
assert (p.support<=p.cn).all()
assert p.query('prior>0').ra.sum()==0
for t in range(1997,2022,4):
 q=pd.read_csv(f'queries{t}.csv')
 a=q[(q.outcome=='first')&(q.model=='RA')].sort_values('n').iloc[-1]
 data=load(t)
 ix=np.where(data[:,0]==a.anchor)[0];x=data[ix]
 assert len(x)==a.n and len(set(x[:,1]))==len(ix)
 for j in [2,3]:
  for k in range(4,16):
   value=q[(q.anchor==a.anchor)&(q.model==names[k])&(q.outcome==names[j])].AP.iloc[0]
   if x[:,j].sum():
    assert abs(value-average_precision_score(x[:,j],x[:,k]))<1e-7
  assert q[q.outcome==names[j]].groupby('model').n.sum().nunique()==1
 print(t,'ok',len(data),q.anchor.nunique())
print('all checks passed')
