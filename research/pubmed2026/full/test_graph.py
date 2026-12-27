"""Independent small matrix oracle, including a future-only label intervention."""
import tempfile,subprocess as sp,pathlib as pl,numpy as np,os
code=pl.Path('graph.cpp').read_text().replace('N=31111','N=9')
with tempfile.TemporaryDirectory() as td:
 os.chdir(td)
 pl.Path('graph.cpp').write_text(code)
 sp.run(['g++','-O3','graph.cpp','-o','graph'],check=True)
 pl.Path('vocab.tsv').write_text(''.join(f'{i} 1980\n' for i in range(1,9)))
 pl.Path('years').mkdir()
 past=[(1993,[1,2])]*13+[(1997,[2,3])]*14+[(1995,[1,4])]*4+[(1997,[3,4])]*12+[(1997,[3,5])]*14+[(1995,[5,6])]*13+[(1996,[3,7])]*15+[(1997,[2,7])]*14+[(1997,[2,8])]*11
 def write(docs):
  for i,(y,x) in enumerate(docs,1):
   with open(f'years/{y}','ab') as f:np.array([i+y,0,y,0,len(x),*x],dtype=np.uint16).tofile(f)
 def score():
  sp.run(['./graph','20','1997'],check=True)
  x=np.fromfile('fold1997.bin',dtype=np.float32).reshape(-1,16)
  return x[np.lexsort((x[:,1],x[:,0]))]
 write(past);a=score();write([(1998,[1,3]),(1999,[1,3])]);b=score()
 assert np.array_equal(a[:,4:],b[:,4:]) and np.array_equal(a[:,:2],b[:,:2])
 assert not a[:,2:4].any() and b[:,2:4].sum()==4 and 8 not in a[:,:2]
 M=np.zeros((9,9));W=M.copy();freq=np.zeros(9);rec=freq.copy()
 for y,(i,j) in past:
  if j!=8:
   for u,v in [(i,j),(j,i)]:M[u,v]+=1;W[u,v]+=2**((y-1997)/4)
  for u in [i,j]:freq[u]+=1;rec[u]+=2**((y-1997)/4)
 G=(M>0)*1.;r=rec/freq.clip(1)
 RA=(G/G.sum(0).clip(1))@G
 H=RA*np.sqrt(np.outer(r,r))
 def walk(A):return (A/A.sum(0).clip(1))@A
 T=np.sqrt(W.sum(0)/M.sum(0).clip(1))
 for _ in range(500):
  q=M*np.outer(T,T);T*=np.sqrt(W.sum(0)/q.sum(0).clip(1e-20))
 for row in a:
  i,j=map(int,row[:2]);assert not M[i,j]
  assert np.allclose(row[[6,7,8,14,15]],[z[i,j] for z in (RA,H,walk(W),walk(q),walk(M))],rtol=5e-5)
 print('OK',len(a))
