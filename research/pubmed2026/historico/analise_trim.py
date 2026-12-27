import numpy as np,pandas as pd
from pathlib import Path
if Path('pred.bin').exists():
    x=np.memmap('pred.bin',dtype='f',mode='r').reshape(-1,9)
    assert np.isfinite(x).all()
    ids=np.fromfile('labels.bin',dtype=np.int32,count=128)
    labels=np.fromfile('labels.bin',dtype='u1',offset=512).reshape(128,31111)
    bounds=np.r_[0,np.flatnonzero(np.diff(x[:,0]))+1,len(x)]
    bounds=bounds[:129]
    assert len(bounds)==129
    rows=[]
    for i,(lo,hi) in enumerate(zip(bounds[:-1],bounds[1:])):
        z=x[lo:hi];a=int(z[0,0]);assert a==ids[i]
        c=z[:,1].astype(int)
        assert len(np.unique(c))==len(c)
        y=labels[i,c]
        perm=np.random.default_rng(743+2026+a).permutation(len(c))
        for j,name in enumerate(('AA','RA','H','W4','Q','W0','Residual'),2):
            v=z[:,j];order=perm[np.argsort(-v[perm],kind='stable')]
            ends=np.r_[np.flatnonzero(np.diff(v[order])),len(c)-1]
            for flag,goal in ((1,'final'),(2,'new2026')):
                b=((y[order]&flag)>0)
                h=b.cumsum()[ends]
                ap=np.diff(h,prepend=0)@(h/(ends+1))/h[-1] if h[-1] else np.nan
                rows.append([a,len(c),goal,h[-1],name,ap,b[:20].mean(),b[:100].sum()])
    df=pd.DataFrame(rows,columns='anchor n goal positives model AP P20 hits100'.split())
    df.to_csv('anchors.csv',index=False)
else:
    df=pd.read_csv('anchors.csv')
tab=df.groupby(['goal','model']).agg(N=('n','sum'),positives=('positives','sum'),queries=('AP','count'),MAP=('AP','mean'),P20=('P20','mean'),hits100=('hits100','mean'))
tab.to_csv('resultados.csv');print(tab.to_string())
rows=[]
for goal,g in df.groupby('goal'):
    for metric in ['AP','P20','hits100']:
        x=g.pivot(index='anchor',columns='model',values=metric).dropna()
        r=np.random.default_rng(2841)
        boot=r.integers(len(x),size=(5000,len(x)))
        for ref in ('H','W4','Q','RA','W0'):
            d=(x.Residual-x[ref]).to_numpy()
            l,u=np.quantile(d[boot].mean(axis=1),[.025,.975])
            rows.append([goal,metric,ref,len(x),d.mean(),l,u,(d>0).sum()])
out=pd.DataFrame(rows,columns='goal metric reference n delta low high wins'.split())
out.to_csv('intervalos.csv',index=False)
print(out[out.metric=='AP'].to_string())
