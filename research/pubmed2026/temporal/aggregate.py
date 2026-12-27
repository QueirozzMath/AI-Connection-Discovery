import os
os.environ['OPENBLAS_NUM_THREADS']='1'
import pandas as pd,numpy as np
models=[]
check=['H','W4','RA','EdgeBank']
for key,name in [('gm','GraphMixer'),('tg','TGAT')]:
 for seed in [42,43,44]:
  prefix='' if (key=='gm' and seed==42) else f'{key}{seed}_'
  frame=pd.read_csv(prefix+'queries.csv').sort_values(['anchor','model','outcome']).reset_index(drop=True)
  controls=frame[frame.model.isin(check)].reset_index(drop=True)
  if prefix=='':
   ref=controls
   models.append(ref.assign(seed=0))
  else:pd.testing.assert_frame_equal(controls,ref)
  assert len(frame)==512*2*5
  models.append(frame[frame.model==name].assign(seed=seed))
allrows=pd.concat(models)
s=allrows.groupby(['outcome','model','seed'])[['AP','P20','hits100']].mean().reset_index()
s.to_csv('byseed.csv',index=False)
agg=s.groupby(['outcome','model'])[['AP','P20','hits100']].agg(['mean','std'])
agg.columns=['_'.join(x) for x in agg.columns]
print(agg.to_string())
agg.to_csv('aggregate.csv')
# Average over seeds before paired resampling, preserving common anchors.
d=allrows.groupby(['outcome','anchor','model']).AP.mean().unstack('model')
rng=np.random.default_rng(130)
out=[]
for k,df in d.groupby(level=0):
 df=df.dropna()
 for m in ['TGAT','GraphMixer','RA','W4']:
  diff=(df.H-df[m]).to_numpy()
  lo,hi=np.quantile(rng.choice(diff,(5000,len(diff))).mean(axis=1),[.025,.975])
  out.append((k,m,len(diff),diff.mean(),lo,hi))
pd.DataFrame(out,columns=['outcome','comparison','anchors','H_minus_comparison','lo','hi']).to_csv('paired.csv',index=False)
