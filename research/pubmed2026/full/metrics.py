import numpy as np,pandas as pd,sys,os
from sklearn.ensemble import HistGradientBoostingClassifier
names='A C first repeat CN AA RA H W4 PA rec volume cosine supported Q W0'.split()
def load(t):return np.memmap(f'fold{t}.bin',mode='r',dtype=np.float32).reshape(-1,len(names))
def evaluate(t):
 data=load(t)
 models={}
 if t>1997:
  old=load(t-4)
  # sort by anchor to keep the training subsample invariant to thread scheduling
  start=np.r_[0,np.flatnonzero(np.diff(old[:,0]))+1,len(old)]
  order=np.argsort(old[start[:-1],0])
  sample=np.concatenate([old[start[i]:start[i+1]:10] for i in order])
  for name,cols in [('GBbase',[4,5,6,9,10,11,12,13,14,15]),('GBpath',[4,5,6,9,10,11,12,13,14,15,8])]:
   model=HistGradientBoostingClassifier(max_iter=60,max_leaf_nodes=15,learning_rate=.09,l2_regularization=1,early_stopping=False,random_state=17)
   model.fit(sample[:,cols],sample[:,2])
   models[name]=(model,cols)
 rows=[]
 edges=np.r_[0,np.flatnonzero(np.diff(data[:,0]))+1,len(data)]
 for lo,hi in zip(edges[:-1],edges[1:]):
  q=data[lo:hi];a=int(q[0,0]);n=len(q)
  assert len(set(q[:,1]))==n and np.all(q[:,3]<=q[:,2]) and np.isfinite(q).all()
  scores=dict(zip(names[4:],q[:,4:].T))
  for name,(model,cols) in models.items():scores[name]=model.decision_function(q[:,cols])
  scores['ratio']=q[:,8]/q[:,14].clip(1e-25)
  perm=np.random.default_rng(743+t+a).permutation(n)
  for name,s in scores.items():
   ids=perm[np.argsort(-s[perm],kind='stable')]
   ends=np.r_[np.flatnonzero(np.diff(s[ids])),n-1]
   for k in [2,3]:
    y=q[ids,k];p=y.cumsum(dtype=float)[ends]
    ap=(np.diff(p,prepend=0)@(p/(ends+1)))/p[-1] if p[-1] else np.nan
    rows.append([t,a,n,names[k],int(p[-1]),name,ap,y[:20].mean(),y[:100].sum()])
 df=pd.DataFrame(rows,columns='year anchor n outcome positives model AP P20 hits100'.split()).sort_values(['anchor','outcome','model'])
 df.to_csv(f'queries{t}.tmp',index=False)
 os.replace(f'queries{t}.tmp',f'queries{t}.csv')
if __name__=='__main__':
 import fcntl
 for t in sys.argv[1:]:
  with open(f'fold{t}.lock','w') as lock:
   fcntl.flock(lock,fcntl.LOCK_EX)
   if not os.path.exists(f'queries{t}.csv') or os.path.getmtime(f'queries{t}.csv')<os.path.getmtime(f'fold{t}.bin'):
    evaluate(int(t))
