"""Evaluate fixed rankings per anchor on the PubMed 2026 benchmark."""
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
import numpy as np,pandas as pd,sys
root=Path(__file__).resolve().parent
datafolder=Path(sys.argv[1]) if len(sys.argv)>1 else root.parent/'full'
def fold(t):
 x=np.memmap(datafolder/f'fold{t}.bin',mode='r',dtype='f').reshape(-1,16)
 edges=np.r_[0,np.flatnonzero(np.diff(x[:,0]))+1,len(x)]
 rows=[]
 for i,j in zip(edges[:-1],edges[1:]):
    q=x[i:j];a=int(q[0,0]);y=q[:,2:4]
    h=q[:,7];ratio=q[:,8].astype(float)/q[:,14];r=q[:,10].astype(float)
    p=q[:,13].astype(float)/q[:,6]
    assert (p>0).all() and p.max()<=1.0001 and (ratio>0).all()
    p=np.minimum(1,p)
    smooth=h*np.sqrt((ratio+1-p)/(2-p))
    support=smooth*np.sqrt(1+p)
    s=h*np.sqrt(ratio)
    perm=np.random.default_rng(743+t+a).permutation(j-i)
    for m,z in [('H',h),('S',s),('smooth',smooth),('support',support),('main',support*r**.25),
                ('activity',s*r**.25),('count',s*np.sqrt(1+p)),('exposure',s*(q[:,11].astype(float))**.125)]:
        ids=perm[np.argsort(-z[perm],kind='stable')]
        last=np.r_[np.flatnonzero(np.diff(z[ids])),j-i-1]
        hit=y[ids].cumsum(axis=0,dtype='d')[last]
        ap=(np.diff(hit,axis=0,prepend=0)*hit/(last+1)[:,None]).sum(0)/np.maximum(hit[-1],1)
        for k,out in enumerate(('first','repeat')):
            rows.append([t,a,out,m,ap[k] if hit[-1,k] else np.nan,hit[-1,k],y[ids[:20],k].mean(),y[ids[:100],k].sum()])
 d=pd.DataFrame(rows,columns='year anchor outcome model AP positives P20 hits100'.split())
 d.sort_values(['anchor','outcome','model']).to_csv(root/f'query{t}.csv',index=False)
 print(t,d[d.outcome=='first'].groupby('model').AP.mean().round(6).to_dict(),flush=True)
if __name__=='__main__':
 with ProcessPoolExecutor(3) as pool:list(pool.map(fold,range(1997,2022,4)))
