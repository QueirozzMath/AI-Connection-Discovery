import numpy as np,pandas as pd,sys
def tab(p):return pd.read_csv('../'+p+'.tsv',sep='\t')
l=tab('ampliacao/controles').assign(source='Lasker')
n=tab('controles').rename(columns={'pmid':'controle'})[['caso','controle']]
key=pd.concat([tab('casos'),tab('casos_extra')]).set_index('pmid').fonte
n['grupo']=n.caso.map(key)
n=n[~n.controle.isin(tab('ampliacao/casos').pmid)].assign(source='Nobel')
m=pd.concat([n,l],ignore_index=True)
if 'prepare' in sys.argv:
 np.savetxt('targets.txt',np.unique(m[['caso','controle']]),fmt='%d')
 sys.exit()
v=pd.read_csv('vocab.tsv',sep='\t',header=None,quoting=3)
v.index+=1
d=pd.read_csv('case_pairs.csv')
nodes=pd.concat([d[['pmid',x,f]].set_axis(['pmid','id','f'],axis=1) for x,f in [('a','fa'),('c','fc')]]).drop_duplicates()
nodes['branch']=nodes.id.map(v[3])
nodes['logpub']=np.log1p(nodes.f)
nodes['cold']=nodes.f<12
nodes['generic']=nodes.id.map(v[4]).isin(['Humans','Animals','Male','Female','Adult','Middle Aged','Aged','Mice','Rats','Adolescent','Young Adult','Child','Infant'])
articles=nodes.groupby('pmid').agg(size=('id','size'),branches=('branch','nunique'),cold=('cold','mean'),logpub=('logpub','median'))
d['eligible']=d.support>0
d['cross']=d.a.map(v[3])!=d.c.map(v[3])
d['novel']=d.prior==0
d['non_generic']=~(d.a.isin(nodes[nodes.generic].id.unique())|d.c.isin(nodes[nodes.generic].id.unique()))
articles=articles.join(d.groupby('pmid')[['eligible','novel','cross']].mean())
for label,mask in [('',d.eligible),('_specific',d.eligible&d.non_generic)]:
 a=d[mask].groupby('pmid')[['cn','support','ra','h']].median()
 articles=articles.join(a.add_suffix(label))
articles.to_csv('articles.csv')
rows=[]
for source,g in m.groupby('source'):
 for mode in ['all','exact']:
  if mode=='exact':g=g[g.caso.map(articles['size'])==g.controle.map(articles['size'])]
  for metric in articles:
   b=g.copy();b['x']=b.caso.map(articles[metric]);b['y']=b.controle.map(articles[metric]);b=b.dropna()
   b['win']=(b.x>b.y)+.5*(b.x==b.y)
   z=b.groupby(['grupo','caso'])[['x','y','win']].mean()
   diff=z.x-z.y
   groups=diff.groupby(level=0).agg(['sum','count']).to_numpy()
   if len(groups)<2:continue
   rep=groups[np.random.default_rng(743).integers(len(groups),size=(10000,len(groups)))].sum(1)
   rows.append([source,mode,metric,len(z),len(groups),b.controle.nunique(),len(b),z.x.mean(),z.y.mean(),diff.mean(),*np.quantile(rep[:,0]/rep[:,1],[.025,.975]),z.win.mean()])
r=pd.DataFrame(rows,columns='source mode metric cases groups controls matches case_mean control_mean diff low high win'.split())
r.to_csv('panel.csv',index=False)
print(r.query("metric in ['ra','h','eligible','branches','ra_specific']").round(5).to_string(index=False))
