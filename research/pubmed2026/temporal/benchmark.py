import os
for key in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS'):os.environ[key]='1'
import torch as T,torch.nn as nn,numpy as np,pandas as pd
T.set_num_threads(1)
N=31111
def history(t,tgat=False):
 with open('history'+str(t),'rb') as f:
  counts=np.fromfile(f,'<i4',N*60).reshape(N,60)
  b,y,size,flag=np.fromfile(f,'<u2').reshape(N,20,4).transpose(2,0,1)
 assert y.max()==t and not counts[:,t-1964:].any()
 cat=np.array([0]+['-ABCDEFGHIJKLMNVZ'.index(l.split('\t')[3]) for l in open('../full/vocab.tsv')])
 roots=np.eye(17,dtype='f')[cat][:,1:]
 v=counts.sum(1)
 r=counts@np.exp2((np.arange(60)+1965-t)/4)/v.clip(1)
 nodes=np.column_stack([roots,np.log1p(v),r,np.log1p(counts[:,t-1972:t-1964])]).astype('f')
 edges=np.concatenate([roots[b],np.log1p(size.astype('f'))[:,:,None],flag[:,:,None]],2)
 cos=np.cos((t+1-y.astype('f'))[:,:,None]/10**np.linspace(0,9,16,dtype='f'))*(b>0)[:,:,None]
 # DyGLib takes a mean of softmax-weighted neighbors
 if tgat:return T.Tensor(nodes),T.tensor(b.astype("i")),T.Tensor(edges),T.Tensor(t+1-y.astype("f"))
 pooled=nodes[b].sum(1)/(20*(b>0).sum(1).clip(1)[:,None])
 return T.Tensor(np.concatenate([edges,cos],2)),T.Tensor(nodes+pooled)
def mlp(k,h):
 return nn.Sequential(nn.LayerNorm(k),nn.Linear(k,h),nn.GELU(),nn.Dropout(.1),nn.Linear(h,k),nn.Dropout(.1))
class Mixer(nn.Module):
 def __init__(self):
  super().__init__(); self.token=mlp(20,10);self.channel=mlp(18,72)
 def forward(self,x):
  x=x+self.token(x.transpose(1,2)).transpose(1,2)
  return x+self.channel(x)
class GraphMixer(nn.Module):
 def __init__(self):
  super().__init__()
  self.link=nn.Sequential(nn.Linear(34,18),Mixer(),Mixer())
  self.out=nn.Linear(44,26)
  self.merge=nn.Sequential(nn.Linear(52,26),nn.ReLU(),nn.Linear(26,1))
 def encode(self,h,i):
  e,n=h
  return self.out(T.cat([self.link(e[i]).mean(1),n[i]],1))
def groups(t):
 m=np.memmap('../full/fold%d.bin'%t,'f','r').reshape(-1,16)
 z=np.r_[0,np.flatnonzero(np.diff(m[:,0]))+1,len(m)]
 return sorted([m[i:j] for i,j in zip(z,z[1:])],key=lambda x:x[0,0])
def train(seed=42,architecture=GraphMixer,prefix="",origin=2017):
 h=history(origin,architecture.__name__=="TGAT")
 p,n=[np.concatenate([q[q[:,2]==label,:2] for q in groups(origin)]).astype('i') for label in [1,0]]
 print('train',len(p),len(n),flush=True)
 T.manual_seed(seed);rng=np.random.default_rng(seed);T.use_deterministic_algorithms(True)
 model=architecture();optim=T.optim.Adam(model.parameters(),lr=.002)
 y=T.arange(256).lt(128).float()
 for step in range(500):
  pair=np.concatenate([x[rng.integers(len(x),size=128)] for x in [p,n]])
  z=model.encode(h,T.tensor(pair.flatten())).reshape(256,52)
  loss=nn.functional.binary_cross_entropy_with_logits(model.merge(z).flatten(),y)
  optim.zero_grad();loss.backward();optim.step()
  if step%100==99:print(step,loss.item(),flush=True)
 T.save(model.state_dict(),prefix+'weights.pt')
 return model.eval()
@T.no_grad()
def test(model,prefix="",origin=2021):
 h=history(origin,type(model).__name__=="TGAT")
 z=T.cat([model.encode(h,x) for x in T.arange(N).split(512)])
 rows=[]
 for q in groups(origin):
  a=int(q[0,0]);n=len(q)
  s=model.merge(T.cat([z[a].expand(n,-1),z[T.tensor(q[:,1].astype('i'))]],1)).flatten().numpy()
  perm=np.random.default_rng(743+origin+a).permutation(n)
  for name,v in [(type(model).__name__,s),('EdgeBank',np.zeros(n)),('RA',q[:,6]),('H',q[:,7]),('W4',q[:,8])]:
   ids=perm[np.argsort(-v[perm],kind='stable')]
   ends=np.r_[np.flatnonzero(np.diff(v[ids])),n-1]
   for k in (2,3):
    y=q[ids,k];p=y.cumsum(dtype=float)[ends]
    ap=(np.diff(p,prepend=0)@(p/(ends+1)))/p[-1] if p[-1] else np.nan
    rows.append([a,n,k,int(p[-1]),name,ap,y[:20].mean(),y[:100].sum()])
 df=pd.DataFrame(rows,columns='anchor n outcome positives model AP P20 hits100'.split())
 df.to_csv(prefix+'queries.csv',index=False)
 out=df.groupby(['outcome','model']).agg(n=('n','sum'),pos=('positives','sum'),queries=('anchor','size'),eligible=('AP','count'),MAP=('AP','mean'),P20=('P20','mean'),hits100=('hits100','mean'))
 print(out.to_string());out.to_csv(prefix+'summary.csv')
if __name__=='__main__':test(train())
