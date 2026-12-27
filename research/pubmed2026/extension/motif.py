"""Concentration of new links conditional on their count, within each paper."""
from pathlib import Path
import pandas as pd,numpy as np
from collections import Counter
from math import comb
here=Path(__file__).resolve().parent
def motif(n,edges):
 m=len(edges)
 if n<4 or m<2:return np.nan,np.nan
 pairs=comb(m,2)
 observed=sum(comb(v,2) for v in Counter(i for edge in edges for i in edge).values())/pairs
 # For a fixed edge there are 2(n-2) adjacent edges out of (n choose 2)-1.
 return observed,observed-4/(n+1)
def run():
 d=pd.read_csv(here.parent/'full/case_pairs.csv')
 data=[]
 for pid,g in d.groupby('pmid'):
  n=len(set(g.a)|set(g.c));x=g[g.support>0]
  data.append([pid,n,len(x),*motif(n,list(zip(x.a,x.c)))])
 a=pd.DataFrame(data,columns='pmid n links overlap excess'.split()).set_index('pmid')
 a.to_csv(here/'motif_articles.csv')
 b=here.parent
 l=pd.read_csv(b/'ampliacao/controles.tsv',sep='\t')
 c=pd.read_csv(b/'controles.tsv',sep='\t').rename(columns={'pmid':'controle'})
 c['grupo']=c.caso.map(pd.concat([pd.read_csv(b/p,sep='\t') for p in ['casos.tsv','casos_extra.tsv']]).set_index('pmid').fonte)
 c=c[~c.controle.isin(pd.read_csv(b/'ampliacao/casos.tsv',sep='\t').pmid)]
 results=[]
 for name,q in [('Lasker',l),('Nobel',c)]:
  for exact in ['all','size','both']:
   s=q.copy()
   for col in {'all':[],'size':['n'],'both':['n','links']}[exact]:
    s=s[s.caso.map(a[col])==s.controle.map(a[col])]
   for col in ['overlap','excess']:
    x=s.assign(x=s.caso.map(a[col]),y=s.controle.map(a[col])).dropna(subset=['x','y']).groupby(['grupo','caso'])[['x','y']].mean()
    z=(x.x-x.y).groupby(level=0).agg(['sum','size']).to_numpy()
    if len(z)<2:continue
    rep=z[np.random.default_rng(743).integers(len(z),size=(10000,len(z)))].sum(1)
    results.append([name,exact,col,len(x),len(z),x.x.mean(),x.y.mean(),(x.x-x.y).mean(),*np.quantile(rep[:,0]/rep[:,1],[.025,.975])])
 r=pd.DataFrame(results,columns='source matching metric cases groups case_mean control_mean delta lo hi'.split())
 print(r.round(4).to_string(index=False));r.to_csv(here/'motif.csv',index=False)
if __name__=='__main__':run()
