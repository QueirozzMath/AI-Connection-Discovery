import numpy as np,pandas as pd
from pathlib import Path
p=Path(__file__).resolve().parent
d=pd.concat([pd.read_csv(p/f'residual{t}.csv') for t in range(1997,2022,4)])
out=[]
for (year,event),g in d.groupby(['year','outcome']):
 ref=pd.read_csv(p.parent/'full'/f'queries{year}.csv')
 for col in ['AP','P20']:
  s=g.pivot(index='anchor',columns='gamma',values=col)
  old=ref[(ref.model=='H')&(ref.outcome==event)].set_index('anchor')[col].sort_index()
  assert np.allclose(s[0],old,equal_nan=True,atol=1e-7)
  delta=(s[.5]-s[0]).dropna()
  reps=np.random.default_rng(743).choice(delta.values,(4000,len(delta))).mean(1)
  out.append([year,event,col,*s.mean().values,delta.mean(),*np.quantile(reps,[.025,.975])])
r=pd.DataFrame(out,columns='year outcome metric neg_half H quarter half one delta lo hi'.split())
r.to_csv(p/'comparison.csv',index=False)
print(r.query("outcome=='first' and metric=='AP'").round(6).to_string(index=False))
print(r.groupby(['outcome','metric']).mean().round(6).to_string())
