"""Run from prospectivo with the output directory of freeze.sh."""
import csv,sys
from pathlib import Path
import numpy as np
v=['']+[r.split('\t')[2] for r in Path('../full/vocab.tsv').read_text().splitlines()]
x=np.memmap(Path(sys.argv[1])/'fold2026.bin','f','r').reshape(-1,16)
assert not x[:,2:4].any()
bounds=np.r_[0,np.flatnonzero(np.diff(x[:,0]))+1,len(x)]
assert len(bounds)==513
with open('predictions.csv','w',newline='') as f:
    writer=csv.writer(f,lineterminator='\n')
    writer.writerow(['query','rank','H','S','count'])
    for i,j in sorted(zip(bounds,bounds[1:]),key=lambda p:x[p[0],0]):
        q=x[i:j]
        assert len(q)>=100 and (q[:,14]>0).all()
        h=q[:,7]
        s=h*np.sqrt(q[:,8].astype(float)/q[:,14])
        a=int(q[0,0])
        top=[np.lexsort((q[:,1],-score))[:100] for score in (h,s,s*np.sqrt(1+np.minimum(1,q[:,13].astype(float)/q[:,6])))]
        for k,(b,c,d) in enumerate(zip(*top),1):
            writer.writerow([v[a],k,v[int(q[b,1])],v[int(q[c,1])],v[int(q[d,1])]])
print(len(x))
