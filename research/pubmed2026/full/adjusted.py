"""Descriptive matched differences adjusted for residual indexing differences."""
import pandas as pd,numpy as np
a=pd.read_csv('articles.csv').set_index('pmid')
pair=pd.read_csv('../ampliacao/controles.tsv',sep='\t')
out=[]
for response in ['ra','h','ra_specific','eligible','branches']:
 for cols in [['size'],['size','cold','logpub']]:
  x=pair.copy()
  for k in [response,*cols]:
   x[k]=x.caso.map(a[k])-x.controle.map(a[k])
  x=x.dropna().groupby(['grupo','caso']).mean().reset_index()
  X=np.column_stack([np.ones(len(x)),x[cols].values])
  y=x[response].values
  c=np.linalg.lstsq(X,y,rcond=None)[0]
  groups=x.grupo.astype('category').cat.codes.values
  rng=np.random.default_rng(743)
  estimates=[]
  for j in range(4000):
   m=max(groups)+1
   w=np.bincount(rng.integers(m,size=m),minlength=m)[groups]**.5
   estimates.append(np.linalg.lstsq(w[:,None]*X,y*w,rcond=None)[0][0])
  out.append([response,'+'.join(cols),len(y),y.mean(),c[0],*np.quantile(estimates,[.025,.975])])
r=pd.DataFrame(out,columns=['response','controls','cases','raw','intercept','lower','upper'])
r.to_csv('adjusted.csv',index=False)
print(r.round(5).to_string(index=False))
