import numpy as np,pandas as pd
d=pd.concat([pd.read_csv(f'queries{t}.csv') for t in range(1997,2022,4)])
r=d.groupby(['year','outcome','model']).agg(queries=('anchor','size'),valid=('AP','count'),pairs=('n','sum'),positives=('positives','sum'),MAP=('AP','mean'),P20=('P20','mean'),hits100=('hits100','mean')).reset_index()
r.to_csv('summary.csv',index=False)
print(r.query('outcome=="first"').pivot(index='year',columns='model',values='MAP').round(4).to_string())
v=[]
for (year,out),g in d.groupby(['year','outcome']):
 for metric in ['AP','P20']:
  p=g.pivot(index='anchor',columns='model',values=metric)
  for a,b in [('H','RA'),('W4','Q'),('W4','W0'),('W4','H'),('W4','volume'),('GBpath','GBbase')]:
   if a not in p:continue
   x=(p[a]-p[b]).dropna().values
   dist=np.random.default_rng(743).choice(x,(4000,len(x))).mean(1)
   v.append([year,out,metric,a,b,x.mean(),*np.quantile(dist,[.025,.975]),(x>0).mean()])
pd.DataFrame(v,columns='year outcome metric a b delta lo hi wins'.split()).to_csv('diff.csv',index=False)
