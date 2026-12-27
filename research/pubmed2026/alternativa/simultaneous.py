"""Cluster sandwich for the mean of seven paired fold means, six contrasts."""
from pathlib import Path
from scipy.stats import norm
import pandas as pd
import numpy as np
p=Path(__file__).resolve().parent
df=pd.concat(pd.read_csv(p/f'query{t}.csv') for t in range(1997,2022,4))
x=df.query("outcome=='first'").pivot(index=['year','anchor'],columns='model',values='AP')
assert (x.isna().sum(1).isin([0,8])).all()
x=x.dropna()
d=x.drop(columns=['H','S']).sub(x.S,axis=0)
g=d.groupby(level='year')
assert len(g)==7 and d.shape[1]==6
influence=((d-g.transform('mean'))/g.transform('count')/7).groupby(level='anchor').sum()
n=len(influence)
se=np.sqrt(influence.pow(2).sum()*n/(n-1))
estimate=g.mean().mean()
w=norm.isf(.025/6)*se
out=pd.DataFrame(dict(delta=estimate,se=se,lower=estimate-w,upper=estimate+w,clusters=n))
print(out)
out.to_csv(p/'simultaneous.csv')
