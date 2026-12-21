"""Build a deterministic, taxonomy-aware graph layout, offline.
Layout priors are not scientific graph edges. Exact atlas edge data are untouched.
Dependencies: numpy, scipy. Regenerate with:
    python scripts/atlas-layout-clustered.py public/data
"""
import argparse
import gzip
import hashlib
import json
import math
from collections import Counter
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.spatial import cKDTree

def read(path):
    with gzip.open(path, "rt") as fp:
        return json.load(fp)

def quotient(W, groups):
    P = coo_matrix((np.ones(len(groups)), (np.arange(len(groups)), groups)), shape=(len(groups), int(groups.max())+1)).tocsr()
    q = (P.T @ W @ P).toarray()
    total = q.sum(axis=1)
    q = q / np.sqrt(np.maximum(1e-12, total[:,None]*total[None,:]))
    np.fill_diagonal(q, 0)
    if q.max()>0: q /= q.max()
    return q

def mds(q, seed):
    n = len(q)
    if n == 1: return np.zeros((1,2))
    d = 0.6 + 1.4 * (1-np.sqrt(q))
    np.fill_diagonal(d,0)
    J = np.eye(n)-np.ones((n,n))/n
    B = -0.5*J@(d*d)@J
    eig, vec = np.linalg.eigh(B)
    x = vec[:,-2:]*np.sqrt(np.maximum(eig[-2:],1e-5))
    # deterministic orientation
    for j in range(2):
        if x[np.argmax(np.abs(x[:,j])),j]<0: x[:,j]*=-1
    return x + np.random.default_rng(seed).normal(0, 0.015, x.shape)

def pack(q, radii, seed, overlap=0.84):
    n = len(q)
    if n == 1:return np.zeros((1,2))
    pos = mds(q,seed)
    pos *= (math.sqrt(np.sum(radii*radii))*1.15/max(np.linalg.norm(pos,axis=1).max(),0.1))
    pair_r = radii[:,None]+radii[None,:]
    strength = np.sqrt(q)
    goal = pair_r*(overlap+0.52*(1-strength))
    # attraction between observed groups; bounded repulsion produces contiguous regions.
    for i in range(200):
        diff = pos[:,None,:]-pos[None,:,:]
        dist = np.maximum(np.linalg.norm(diff,axis=2),1e-8)
        push = np.maximum(pair_r*overlap-dist,0)
        pull = (dist-goal)*(.025+.19*strength)
        force = (np.where(dist<pair_r*overlap,1.8*push,-pull))/dist
        np.fill_diagonal(force,0)
        step = np.sum(force[:,:,None]*diff,axis=1)/max(1,n**.52)
        pos += np.clip(step,-np.max(radii)*.09,np.max(radii)*.09) * (0.9-i*.002)
        pos -= np.average(pos,axis=0,weights=radii*radii)
    return pos

def quality(coords, cats, W, edge_i, edge_j, count_weights):
    p = coords - np.mean(coords,axis=0)
    p /= max(1e-8,np.sqrt(np.mean(np.sum(p*p,axis=1))))
    _, nn = cKDTree(p).query(p,k=11,workers=-1)
    purity = np.mean(cats[nn[:,1:]]==cats[:,None])
    d = np.linalg.norm(p[edge_i]-p[edge_j],axis=1)
    # cosine-weighted distances, measured using observed MeSH pairs only.
    mean = np.average(d,weights=count_weights)
    cross = cats[edge_i]!=cats[edge_j]
    return {"sameCategory10NN":round(float(purity),6),"meanWeightedEdgeDistance":round(float(mean),6),"meanWeightedIntercategoryEdgeDistance":round(float(np.average(d[cross],weights=count_weights[cross])),6)}

def build(root, alpha=.58):
    atlas=read(root/"archive/mesh-overview.json.gz")
    vocab=read(root/"mesh-vocabulary.json.gz")
    prev=read(root/"archive/mesh-layout-drl.json.gz")
    manifest=json.loads((root/"mesh-neighborhoods/manifest.json").read_text())
    revision=atlas["revision"]; assert prev["revision"]==manifest["revision"]==revision
    ids=np.array([item[0] for item in atlas["nodes"]]); freqs=np.array([item[1] for item in atlas["nodes"]],dtype=float)
    index={id:i for i,id in enumerate(ids)}; N=len(ids)
    tree_entries={int(id[1:]):ts for id,_,ts,_ in vocab["descriptors"]}
    primary=[tree_entries[id][0] if tree_entries[id] else "X" for id in ids]
    cat_names=sorted(set(t[0] for t in primary)); cat_idx={c:i for i,c in enumerate(cat_names)}
    cats=np.array([cat_idx[t[0]] for t in primary]); old=np.asarray(prev["coordinates"]).reshape(-1,2)/100
    ix=[]; iy=[]; vals=[]; directed=0
    for path in sorted((root/"mesh-neighborhoods").glob("*.json.gz")):
        shard=read(path); assert shard["revision"]==revision
        for mid,(_,_,pairs) in shard["rows"].items():
            a=index[int(mid)]
            for other,w in pairs:
                b=index[other]
                if a==b:continue
                ix.append(a);iy.append(b);vals.append(w);directed+=1
    assert directed==manifest["exportedDirectedEdges"], (directed,manifest["exportedDirectedEdges"])
    cnt=coo_matrix((np.array(vals,dtype=np.float64),(ix,iy)),shape=(N,N)).tocsr()
    cnt=cnt.maximum(cnt.T).tocoo()
    mask=cnt.row<cnt.col
    edge_i=cnt.row[mask];edge_j=cnt.col[mask];raw=cnt.data[mask]
    wt=np.sqrt(raw/np.sqrt(np.maximum(1,freqs[edge_i])*np.maximum(1,freqs[edge_j])))
    # Large hub frequencies do not dominate normalized association strength.
    wt=np.clip(wt,.015,1.0)
    real=coo_matrix((np.r_[wt,wt],(np.r_[edge_i,edge_j],np.r_[edge_j,edge_i])),shape=(N,N)).tocsr()
    W=real.copy()
    # Modest MeSH tree relationship prior: only affects display geometry.
    by_tree={t:index[int(mid[1:])] for mid,_,ts,_ in vocab["descriptors"] for t in ts}
    pa=[];pb=[]
    for code,child in by_tree.items():
        parent=by_tree.get(code.rpartition(".")[0])
        if parent is not None and parent!=child:pa.append(child);pb.append(parent)
    W+=coo_matrix((np.full(len(pa)*2,.10),(np.r_[pa,pb],np.r_[pb,pa])),shape=(N,N)).tocsr()
    # Partition by main MeSH category and tree branch. Large branches get another level.
    broad=Counter(t.split(".")[0] for t in primary)
    sub=[".".join(t.split(".")[:2]) if broad[t.split(".")[0]]>450 and "." in t else t.split(".")[0] for t in primary]
    groups=sorted(set(sub)); grp_map={g:i for i,g in enumerate(groups)}
    gid=np.array([grp_map[g] for g in sub]); sizes=np.bincount(gid,minlength=len(groups)); csizes=np.bincount(cats)
    q=quotient(W,gid); cq=quotient(real,cats)
    centers=pack(cq,np.sqrt(csizes)*.95,2026,overlap=.76)
    group_center=np.zeros((len(groups),2)); group_radius=np.zeros(len(groups))
    rng=np.random.default_rng(20261220)
    for c,cat in enumerate(cat_names):
        gs=np.array([i for i,g in enumerate(groups) if g[0]==cat]); rs=np.sqrt(sizes[gs])*.93
        local=pack(q[np.ix_(gs,gs)],rs,2026+c,overlap=.76)
        extent=max(np.linalg.norm(local,axis=1)+rs)
        factor=(np.sqrt(csizes[c])*.97)/max(extent,1)
        group_center[gs]=local*factor+centers[c]
        group_radius[gs]=rs*factor
    # Use original DrL local ordering as initialization; area proportional to descriptor count.
    initial=np.zeros((N,2))
    for g in range(len(groups)):
        ni=np.flatnonzero(gid==g)
        centered=old[ni]-np.median(old[ni],axis=0)
        order=ni[np.argsort(np.linalg.norm(centered,axis=1),kind="stable")]
        theta=np.arange(len(ni))*2.399963229728653 + rng.uniform(0,2*np.pi)
        radial=np.sqrt((np.arange(len(ni))+.5)/len(ni))*group_radius[g]
        local=np.c_[np.cos(theta)*radial,np.sin(theta)*radial]
        initial[order]=group_center[g]+local+rng.normal(0,.08,(len(ni),2))
    # Soft within-category emphasis, not a hard wall. Actual intercategory links
    # retain attraction and pull interdisciplinary nodes toward neighboring regions.
    G=W.tocoo()
    data=G.data*np.where(cats[G.row]==cats[G.col],1.25,.92)
    G=coo_matrix((data,(G.row,G.col)),shape=(N,N)).tocsr()
    degree=np.asarray(G.sum(axis=1)).ravel()
    transition=diags(1/np.maximum(degree,1e-10))@G
    pos=initial.copy()
    # A local repulsion term prevents hub collapse and keeps nodes individually selectable.
    for iteration in range(65):
        mean=transition@pos
        mean[degree==0]=pos[degree==0]
        shift=mean-pos
        length=np.linalg.norm(shift,axis=1)
        # bounded graph forces; soften cross-region shifts rather than enforcing boundaries
        shift*=np.minimum(1,(1.6+.025*np.sqrt(csizes[cats]))/np.maximum(length,1e-9))[:,None]
        dist,near=cKDTree(pos).query(pos,k=10,workers=-1)
        diff=pos[:,None,:]-pos[near[:,1:]]
        distance=np.maximum(dist[:,1:],1e-6)
        push=np.maximum(1.15-distance,0)/distance
        repel=np.sum(diff*push[:,:,None],axis=1)*.14
        # Reduce anchor tether for descriptors with many cross-category associations.
        tether=.045*(initial-pos)
        pos+=alpha*shift+tether+repel
    pos-=np.average(pos,axis=0)
    # Fit viewport without anisotropic distortion.
    pos*=94/max(np.ptp(pos,axis=0))
    before=quality(old,cats,real,edge_i,edge_j,wt)
    after=quality(pos,cats,real,edge_i,edge_j,wt)
    result={"revision":revision,"algorithm":"MeSH cluster-aware weighted backbone and soft-force refinement (DrL initialization)","coordinates":np.rint(pos*100).astype(int).ravel().tolist()}
    metrics={"observedDirectedLinks":int(directed),"observedUniqueBackbonePairs":int(len(edge_i)),"taxonomyLayoutOnlyLinks":len(pa),"subregions":len(groups),"sameCategory10NNBefore":before["sameCategory10NN"],"sameCategory10NNAfter":after["sameCategory10NN"],"meanWeightedEdgeDistanceBefore":before["meanWeightedEdgeDistance"],"meanWeightedEdgeDistanceAfter":after["meanWeightedEdgeDistance"],"meanWeightedIntercategoryDistanceBefore":before["meanWeightedIntercategoryEdgeDistance"],"meanWeightedIntercategoryDistanceAfter":after["meanWeightedIntercategoryEdgeDistance"],"metricNormalization":"Both coordinate sets centered and scaled to unit RMS radius; distances weighted by square-root cosine co-indexing."}
    return result,metrics,old,pos,cats

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("root",type=Path);p.add_argument("--alpha",type=float,default=.58);p.add_argument("--plot",type=Path);p.add_argument("--no-write",action="store_true")
    args=p.parse_args()
    data,metrics,old,pos,cats=build(args.root,args.alpha)
    print(json.dumps(metrics,indent=2))
    if not args.no_write:
        output=args.root/"archive/mesh-layout.json.gz"
        output.write_bytes(gzip.compress(json.dumps(data,separators=(",",":")).encode(),mtime=0))
        audit=Path(__file__).resolve().parents[1]/"src/lib/mesh-overview.audit.json"
        info=json.loads(audit.read_text());info["layoutBytes"]=output.stat().st_size;info["layoutSha256"]=hashlib.sha256(output.read_bytes()).hexdigest();info["layout"]=data["algorithm"];info["layoutMetrics"]=metrics;audit.write_text(json.dumps(info,indent=2)+"\n")
    if args.plot:
        import matplotlib;matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        fig,axes=plt.subplots(1,2,figsize=(14,7),facecolor="#0b111d")
        for ax,co,title in zip(axes,[old,pos],["Previous DrL","New cluster-aware projection"]):
            ax.set_facecolor("#0b111d");ax.scatter(co[:,0],co[:,1],c=cats,cmap="tab20",s=.65,alpha=.85,linewidths=0);ax.set_aspect("equal");ax.set_title(title,color="white");ax.axis("off")
        fig.savefig(args.plot,dpi=150,bbox_inches="tight",facecolor=fig.get_facecolor())
