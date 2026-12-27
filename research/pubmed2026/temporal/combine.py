from pathlib import Path
import pandas as pd
import numpy as np
rows=[]
for t in range(2001,2022,4):
    data=pd.read_csv(f'../extension/residual{t}.csv')
    for prefix,name in [('tg','TGAT'),('gm','GraphMixer')]:
        df=pd.read_csv(f'{prefix}{t}_queries.csv')
        for outcome,label in [(2,'first'),(3,'repeat')]:
            subset=data[data.outcome==label]
            h=subset[subset.gamma==0].set_index('anchor').AP.sort_index()
            s=subset[subset.gamma==.5].set_index('anchor').AP.sort_index()
            q=df[df.outcome==outcome].pivot(index='anchor',columns='model',values='AP')
            assert len(q)==512 and q.index.equals(h.index)
            np.testing.assert_allclose(q.H,h,equal_nan=True,atol=1e-7)
            delta=(s-q[name]).dropna()
            lo,hi=np.quantile(np.random.default_rng(173+t).choice(delta.values,(4000,len(delta))).mean(1),[.025,.975])
            rows.append([t,label,name,len(delta),h.mean(),s.mean(),q[name].mean(),delta.mean(),lo,hi])
out=pd.DataFrame(rows,columns='year outcome model n H S MAP delta low high'.split())
out.to_csv('rolling.csv',index=False)
print(out.groupby(['outcome','model'])[['H','S','MAP','delta']].mean())
