from pathlib import Path
import pandas as pd
d=pd.read_csv('summary.csv')
x=pd.read_csv('diff.csv')
for out in ['first','repeat']:
 print(out)
 t=d[d.outcome==out]
 print(t.groupby('model')[['MAP','P20']].mean().round(6))
 print(t[t.model=='RA'][['pairs','positives','queries','valid']].sum())
 for k,g in x[(x.outcome==out)&(x.metric=='AP')].groupby(['a','b']):
  print(k,round(g.delta.mean(),6),int((g.lo>0).sum()),len(g),round(g.delta.min(),6),round(g.delta.max(),6))
 h=t.pivot(index='year',columns='model',values='MAP')
 print((1-(h.W4-h.Q)/(h.W4-h.W0)).round(4))
 print('pooled margin recovered',1-(h.W4-h.Q).mean()/(h.W4-h.W0).mean())
