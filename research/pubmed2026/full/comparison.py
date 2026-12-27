import numpy as np,pandas as pd
d=pd.concat([pd.read_csv(f'strong{t}.csv') for t in range(2001,2022,4)])
rows=[]
for (t,out),g in d.groupby(['year','outcome']):
 for name in ['AP','P20']:
  p=g.pivot(index='anchor',columns='model',values=name).dropna()
  a,b=p.GB_H_W,p.GB_H
  delta=(a-b).values
  v=np.random.default_rng(743).choice(delta,(4000,len(delta))).mean(1)
  rows.append([t,out,name,len(p),a.mean(),b.mean(),delta.mean(),*np.quantile(v,[.025,.975])])
r=pd.DataFrame(rows,columns='year outcome metric n GB_H_W GB_H delta lo hi'.split())
print(r.query("outcome=='first' and metric=='AP'").round(6).to_string(index=False))
print(r.groupby(['outcome','metric'])[['GB_H_W','GB_H','delta']].mean())
r.to_csv('strong.csv',index=False)
