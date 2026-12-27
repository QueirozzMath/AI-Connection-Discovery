"""Exploratory heterogeneity and sensitivity to weighting origins."""
import pandas as pd, numpy as np
d=pd.concat([pd.read_csv(f'queries{t}.csv') for t in range(1997,2022,4)])
data=[]
for outcome in ['first','repeat']:
 for metric in ['AP','P20']:
  z=d[d.outcome==outcome]
  v=z.pivot(index=['year','anchor'],columns='model',values=metric)
  for a,b in [('H','RA'),('W4','Q'),('W4','W0'),('GBpath','GBbase'),('H','W4')]:
   x=(v[a]-v[b]).dropna()
   g=x.groupby(level=0).mean()
   for lab,e in [('all',g),('pre2020',g[g.index<=2013]),('last2',g[g.index>2013])]:
    loo=(e.sum()-e)/(len(e)-1)
    data.append([outcome,metric,a,b,lab,len(e),e.mean(),(e>0).sum(),loo.min(),loo.max()])
pd.DataFrame(data,columns='outcome metric a b era origins mean_delta wins loo_min loo_max'.split()).to_csv('robustness.csv',index=False)
