"""Refine original DrL positions without prescribing category-wide regions."""
import argparse,gzip,hashlib,json
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix,diags
from scipy.spatial import cKDTree
def gz(path): return json.loads(gzip.decompress(path.read_bytes()))
def run(root,output,plot,alpha=.36):
    atlas=gz(root/'archive/mesh-overview.json.gz');old=gz(root/'archive/mesh-layout-drl.json.gz');vocab=gz(root/'mesh-vocabulary.json.gz')
    manifest=json.loads((root/'mesh-neighborhoods/manifest.json').read_text());revision=atlas['revision'];assert old['revision']==manifest['revision']==revision
    ids=np.array([r[0] for r in atlas['nodes']]);freq=np.array([r[1] for r in atlas['nodes']]);N=len(ids);idx={v:i for i,v in enumerate(ids)}
    trees={int(d[0][1:]):(d[2][0] if d[2] else 'X') for d in vocab['descriptors']};names=sorted(set(t[0] for t in trees.values()));cat=np.array([names.index(trees[a][0]) for a in ids])
    X=np.asarray(old['coordinates'],dtype=float).reshape(-1,2)/100;ix,iy,vals=[],[],[]
    for path in sorted((root/'mesh-neighborhoods').glob('*.json.gz')):
        shard=gz(path);assert shard['revision']==revision
        for mid,(_,_,pairs) in shard['rows'].items():
            for other,w in pairs:ix.append(idx[int(mid)]);iy.append(idx[other]);vals.append(w)
    assert len(vals)==manifest['exportedDirectedEdges']
    cnt=coo_matrix((vals,(ix,iy)),shape=(N,N)).tocsr();cnt=cnt.maximum(cnt.T).tocoo()
    m=cnt.row<cnt.col;a=cnt.row[m];b=cnt.col[m];w=np.sqrt(cnt.data[m]/np.sqrt(np.maximum(freq[a],1)*np.maximum(freq[b],1)));w=np.clip(w,.003,1)
    weighted=(w*np.where(cat[a]==cat[b],3.4,1.0))**1.45
    W=coo_matrix((np.r_[weighted,weighted],(np.r_[a,b],np.r_[b,a])),shape=(N,N)).tocsr();deg=np.asarray(W.sum(axis=1)).ravel();T=diags(1/np.maximum(deg,1e-12))@W
    origin=X-X.mean(axis=0);rng=np.random.default_rng(20261220);linked=deg>0
    # Nodes without observed edges have no graph position; disperse them near
    # nodes from the same category rather than retaining the artificial grid.
    for c in np.unique(cat):
        un=np.flatnonzero((cat==c)&~linked);pool=np.flatnonzero((cat==c)&linked)
        if not len(pool):pool=np.flatnonzero(linked)
        if len(un):origin[un]=origin[rng.choice(pool,len(un))]+rng.normal(0,1.0,(len(un),2))
    pos=origin.copy()+rng.normal(0,.1,origin.shape);near_cat=np.zeros((N,8),dtype=int)
    for c in np.unique(cat):
        inds=np.flatnonzero(cat==c);_,ni=cKDTree(pos[inds]).query(pos[inds],k=min(9,len(inds)))
        ni=np.asarray(ni).reshape(len(inds),-1);arr=inds[ni[:,1:]] if len(inds)>1 else inds[:,None]
        near_cat[inds]=np.resize(arr,(len(inds),8)) if arr.shape[1]<8 else arr[:,:8]
    target_radius=np.sqrt(np.mean(np.sum(pos[linked]**2,axis=1)))
    for i in range(85):
        delta=T@pos-pos;delta[deg==0]=0
        norm=np.linalg.norm(delta,axis=1);delta*=np.minimum(1,(1.2+.65*np.exp(-i/30))/np.maximum(norm,1e-8))[:,None]
        dist,near=cKDTree(pos).query(pos,k=12,workers=-1);diff=pos[:,None,:]-pos[near[:,1:]];d=np.maximum(dist[:,1:],1e-6)
        repel=(diff*(np.maximum(.41-d,0)/d)[:,:,None]).sum(axis=1)*.27
        local=pos[near_cat].mean(axis=1)-pos;local*=np.minimum(1,1.1/np.maximum(np.linalg.norm(local,axis=1),1e-8))[:,None]
        pos+=alpha*delta+.42*local+repel+(origin-pos)*.065
        pos-=pos[linked].mean(axis=0);radius=np.sqrt(np.mean(np.sum(pos[linked]**2,axis=1)));pos*=1+.12*(target_radius/max(radius,1e-8)-1)
    pos-=pos.mean(axis=0);pos*=94/max(np.ptp(pos,axis=0))
    def quality(p):
        p=p-p.mean(axis=0);p/=np.sqrt(np.mean(np.sum(p*p,axis=1)));_,nn=cKDTree(p).query(p,k=11,workers=-1)
        d=np.linalg.norm(p[a]-p[b],axis=1);cross=cat[a]!=cat[b]
        return np.mean(cat[nn[:,1:]]==cat[:,None]),np.average(d,weights=w),np.average(d[cross],weights=w[cross])
    before=quality(X);after=quality(pos)
    out={"revision":revision,"algorithm":"Original DrL geometry with soft observed-neighborhood refinement","coordinates":np.rint(pos*100).astype(int).ravel().tolist()}
    metrics=dict(observedDirectedLinks=len(vals),observedUniqueBackbonePairs=len(a),sameCategory10NNBefore=float(before[0]),sameCategory10NNAfter=float(after[0]),meanWeightedEdgeDistanceBefore=float(before[1]),meanWeightedEdgeDistanceAfter=float(after[1]),meanWeightedIntercategoryDistanceBefore=float(before[2]),meanWeightedIntercategoryDistanceAfter=float(after[2]),meanDisplacement=float(np.linalg.norm(pos-origin,axis=1).mean()),alpha=alpha,metricNormalization="Both coordinate sets centered and normalized to unit RMS radius.")
    print(json.dumps(metrics,indent=2))
    if output:
        output.write_bytes(gzip.compress(json.dumps(out,separators=(',',':')).encode(),mtime=0))
        audit=Path(__file__).resolve().parents[1]/"src/lib/mesh-overview.audit.json";d=json.loads(audit.read_text());d.update(layoutBytes=output.stat().st_size,layoutSha256=hashlib.sha256(output.read_bytes()).hexdigest(),layout=out['algorithm'],layoutMetrics=metrics);audit.write_text(json.dumps(d,indent=2)+'\n')
    if plot:
        import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
        fig,axes=plt.subplots(1,2,figsize=(14,7),facecolor='#0b111d')
        for ax,pts,title in zip(axes,[X,pos],['Original DrL','Refined DrL']):
            ax.scatter(pts[:,0],pts[:,1],c=cat,cmap='tab20',s=.65,alpha=.85,linewidths=0);ax.set_aspect('equal');ax.set_title(title,color='white');ax.axis('off')
        fig.savefig(plot,dpi=130,bbox_inches='tight',facecolor=fig.get_facecolor())
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('--output',type=Path);p.add_argument('--plot',type=Path);args=p.parse_args();run(args.root,args.output,args.plot)
