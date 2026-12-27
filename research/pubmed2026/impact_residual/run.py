import os
for k in ['OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS']:os.environ[k]='1'
import numpy as np,subprocess as sp,csv,json,time,hashlib
from pathlib import Path
from collections import defaultdict
os.chdir(Path(__file__).resolve().parent)
sp.run(['g++','-O3','-std=c++17','hit.cpp','-o','/tmp/hit_residual'],check=True)
out=[]
for t in (2009,2013,2017):
 d=np.memmap(f'../full/fold{t}.bin',mode='r',dtype='f4').reshape(-1,16)
 e=np.r_[0,np.flatnonzero(np.diff(d[:,0]))+1,len(d)]
 top={}
 for l,h in zip(e,e[1:]):
  x=d[l:h];a=int(x[0,0]);p=np.random.default_rng(743+t+a).permutation(len(x))
  for m,i in dict(R=0,H=7,W4=8,RA=6).items():
   score=x[:,7]*np.sqrt(x[:,8].astype(float)/x[:,14]) if m=='R' else x[:,i]
   r=p[np.argsort(-score[p],kind='stable')[:20]]
   top[a,m]=[int(x[j,1]) for j in r if x[j,2]]
 lines=''.join(f'{a} {c}\n' for (a,m),cs in top.items() for c in cs)
 raw=sp.check_output(['/tmp/hit_residual',str(t)],input=lines,text=True)
 hits={(a,c):(pid,y,n) for a,c,pid,y,n in (map(int,r.split()) for r in raw.splitlines())}
 for (a,m),cs in sorted(top.items()):
  if m=='R':continue
  ws=top[a,'R'];pairs=[]
  for i,c in enumerate(ws):
   if c in cs or (a,c) not in hits:continue
   pid,y,n=hits[a,c]
   for j,b in enumerate(cs):
    if b in ws or (a,b) not in hits:continue
    pid2,y2,n2=hits[a,b]
    if pid!=pid2 and y==y2 and abs(n-n2)<=3:
     pairs.append((abs(n-n2),i+j,c,b,pid,pid2,y,n,n2))
  used=set()
  for _,__,c,b,p,q,y,n,n2 in sorted(pairs):
   if p in used or q in used:continue
   used.update([p,q]);out.append([t,a,m,c,b,p,q,y,n,n2])
 print(t,len(out),flush=True)
with open('pares.csv','w') as f:
 w=csv.writer(f);w.writerow('t a modelo c_res c_base pmid_res pmid_base ano n_res n_base'.split());w.writerows(out)
ids=sorted(set(p for row in out for p in row[5:7]))
print('PMIDs',len(ids),flush=True)
allrows=[]
for i in range(0,len(ids),200):
 url='https://icite.od.nih.gov/api/pubs?pmids='+','.join(map(str,ids[i:i+200]))+'&fl=pmid,year,relative_citation_ratio,citation_count,is_research_article'
 path=Path('/tmp/icite'+hashlib.sha256(url.encode()).hexdigest())
 if not path.exists():
  raw=sp.check_output(['curl','-fsSL','--retry','3',url]);json.loads(raw);path.write_bytes(raw);time.sleep(.35)
 data=json.loads(path.read_bytes())['data'];print(i,len(data),flush=True);allrows.extend(data)
with open('icite.csv','w') as f:
 w=csv.DictWriter(f,fieldnames='pmid year relative_citation_ratio citation_count is_research_article'.split(),extrasaction='ignore');w.writeheader();w.writerows(allrows)
