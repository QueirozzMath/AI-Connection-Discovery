import os
for k in ['OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS']:os.environ[k]='1'
import numpy as np,pandas as pd
from pathlib import Path
os.chdir(Path(__file__).resolve().parent)
x=pd.read_csv('pares.csv')
d=pd.read_csv('icite.csv').set_index('pmid')
assert d.index.is_unique
print('Pares antes',x.groupby('modelo').size(),len(d))
for k in ['res','base']:
 for c in ['year','relative_citation_ratio','citation_count','is_research_article']:
  x[c+k]=x['pmid_'+k].map(d[c])
 x=x[(x['is_research_article'+k]==True)&x['relative_citation_ratio'+k].notna()&(x['year'+k]==x.ano)]
x['logratio']=np.log1p(x.relative_citation_ratiores)-np.log1p(x.relative_citation_ratiobase)
x['delta2']=(x.relative_citation_ratiores>=2).astype(float)-(x.relative_citation_ratiobase>=2)
x['logcit']=np.log1p(x.citation_countres)-np.log1p(x.citation_countbase)
print('PMIDs distintos',len(set(x.pmid_res)|set(x.pmid_base)))
rng=np.random.default_rng(4234)
results=[]
for tag,s in [('todos',x),('exato',x[x.n_res==x.n_base])]+list(x.groupby('t')):
 for m,g in s.groupby('modelo'):
  r=g.groupby('a')[['logratio','delta2','logcit']].mean().values
  rows=[tag,m,len(g),len(r),g.relative_citation_ratiores.median(),g.relative_citation_ratiobase.median()]
  for col in r.T:
   bs=np.array([col[rng.integers(len(col),size=(100,len(col)))].mean(1) for _ in range(50)]).ravel()
   rows.extend([col.mean(),*np.quantile(bs,[.025,.975])])
  results.append(rows)
f=pd.DataFrame(results,columns='amostra modelo pares ancoras mediana_res mediana_base d_log1p_RCR lo hi d_frac2 lo2 hi2 d_log1p_cit lo3 hi3'.split())
f.to_csv('resumo.csv',index=False)
print(f.head(8).round(4).to_string(index=False))
