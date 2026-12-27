"""Paired robustness against H and S at fixed query coverage."""
import numpy as np,pandas as pd
from pathlib import Path
root=Path(__file__).resolve().parent
d=pd.concat(pd.read_csv(root/f'query{t}.csv') for t in range(1997,2022,4))
assert len(d)==7*512*8*2
table=d.groupby(['year','outcome','model']).agg(AP=('AP','mean'),P20=('P20','mean'),hits100=('hits100','mean'),valid=('AP','count'))
table.to_csv(root/'cortes.csv')
mean=table.groupby(['outcome','model']).mean()
mean.to_csv(root/'medias.csv')
print(mean)
check=pd.read_csv(root.parent/'extension'/'comparison.csv')
for item in check.itertuples():
 for model,ref in [('H',item.H),('S',item.half)]:
    assert np.isclose(table.loc[(item.year,item.outcome,model),item.metric],ref,atol=1e-8)
rows=[]
for (t,out),g in d.groupby(['year','outcome']):
 for metric in ['AP','P20','hits100']:
    p=g.pivot(index='anchor',columns='model',values=metric).dropna()
    bootstrap=np.random.default_rng(5201+t).integers(len(p),size=(4000,len(p)))
    for model in ['main','support','smooth','exposure','count','activity']:
        for ref in ['S','H']:
            x=(p[model]-p[ref]).to_numpy()
            low,high=np.quantile(x[bootstrap].mean(axis=1),[.025,.975])
            rows.append([t,out,metric,model,ref,len(p),x.mean(),low,high,(x>0).sum()])
r=pd.DataFrame(rows,columns='year outcome metric model ref n delta low high wins'.split())
r.to_csv(root/'pareado.csv',index=False)
records=[]
for keys,group in r.groupby(['outcome','metric','model','ref']):
 v=group.delta.to_numpy()
 loo=(v.sum()-v)/6
 records.append([*keys,v.mean(),(v>0).sum(),(group.low>0).sum(),loo.min(),loo.max()])
f=pd.DataFrame(records,columns='outcome metric model ref delta positive above_zero loo_min loo_max'.split())
f.to_csv(root/'robustez.csv',index=False)
print(f[f.ref=='S'].to_string(index=False))
