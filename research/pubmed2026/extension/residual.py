"""Fixed square-root correction and sensitivity in the original query universe."""
import numpy as np,pandas as pd
from pathlib import Path
from sklearn.metrics import average_precision_score
base=Path(__file__).resolve().parent
def evaluate(y,scores,perm):
 order=perm[np.argsort(-scores[perm],kind='stable')]
 last=np.r_[np.flatnonzero(np.diff(scores[order])),len(y)-1]
 cum=y[order].cumsum(axis=0,dtype='d')[last]
 ap=(np.diff(cum,axis=0,prepend=0)*cum/(last+1)[:,None]).sum(0)/np.maximum(cum[-1],1)
 return np.where(cum[-1],ap,np.nan),y[order[:20]].mean(0)
def fold(t):
 data=np.memmap(base.parent/'full'/f'fold{t}.bin',dtype='f',mode='r').reshape(-1,16)
 ranges=np.r_[0,np.flatnonzero(np.diff(data[:,0]))+1,len(data)]
 rows=[]
 for i,j in zip(ranges[:-1],ranges[1:]):
  a=int(data[i,0]);q=data[i:j];h,w,null=q[:,7],q[:,8],q[:,14]
  assert np.all(null>0) and np.all(w>0)
  ratio=w.astype(float)/null
  perm=np.random.default_rng(743+t+a).permutation(j-i)
  for g in [-.5,0,.25,.5,1.]:
   s=h*ratio**g
   ap,p=evaluate(q[:,2:4],s,perm)
   if i==0:assert abs(ap[0]-average_precision_score(q[:,2],s))<1e-7 or np.isnan(ap[0])
   for k in range(2):rows.append((t,a,['first','repeat'][k],g,ap[k],p[k]))
 pd.DataFrame(rows,columns='year anchor outcome gamma AP P20'.split()).sort_values(['anchor','outcome','gamma']).to_csv(base/f'residual{t}.csv',index=False)
 print(t,flush=True)
if __name__=='__main__':
 for t in range(1997,2022,4):fold(t)
