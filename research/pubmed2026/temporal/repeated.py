from benchmark import *
class TGAT(nn.Module):
 def __init__(self):
  super().__init__()
  self.freq=nn.Parameter(10**(-T.linspace(0,9,16)))
  self.shift=nn.Parameter(T.zeros(16))
  self.q=nn.Linear(42,42,bias=False)
  self.k=nn.Linear(60,42,bias=False)
  self.v=nn.Linear(60,42,bias=False)
  self.proj=nn.Linear(42,42)
  self.drop=nn.Dropout(.1)
  self.norm=nn.LayerNorm(42)
  self.out=nn.Sequential(nn.Linear(68,26),nn.ReLU(),nn.Linear(26,26))
  self.merge=nn.Sequential(nn.Linear(52,26),nn.ReLU(),nn.Linear(26,1))
 def encode(self,h,i):
  x,b,e,age=h
  node=x[i];nb=b[i]
  raw=T.cat([node,T.cos(self.shift).expand(len(i),16)],1)
  kv=T.cat([x[nb],e[i],T.cos(self.freq*age[i,:,None]+self.shift)],2)
  q=self.q(raw).reshape(-1,2,1,21)
  k=self.k(kv).reshape(-1,20,2,21).transpose(1,2)
  v=self.v(kv).reshape(-1,20,2,21).transpose(1,2)
  logits=q@k.transpose(-1,-2)/np.sqrt(21)
  weights=self.drop(logits.masked_fill(nb[:,None,None,:]==0,-1e10).softmax(-1))
  a=(weights@v).reshape(-1,42)
  y=self.norm(raw+self.drop(self.proj(a)))
  return self.out(T.cat([y,node],1))
if __name__=='__main__':
 import sys
 for arch,key in [(GraphMixer,'gm'),(TGAT,'tg')]:
  for seed in [42,43,44]:
   prefix='' if (arch==GraphMixer and seed==42) else f'{key}{seed}_'
   if '--resume' in sys.argv and os.path.exists(prefix+'summary.csv'):continue
   print(arch.__name__,seed)
   test(train(seed,arch,prefix),prefix)
