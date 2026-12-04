"""Small CPU implementations used by evaluate_temporal.py; no GPU or model download."""

import numpy as np
from scipy import sparse
from scipy.special import expit


def node2vec(adj, seed):
    """Second-order walks and skip-gram with negative sampling, p=1, q=2.

    Rejection sampling produces the original unweighted second-order transition
    probabilities. Train on in-window walk contexts only; no scientific text,
    external embeddings, labels or post-cutoff edges enter training.
    """
    rng = np.random.default_rng(seed)
    n = adj.shape[0]
    degree = np.diff(adj.indptr)
    rows, cols = adj.nonzero()
    keys = np.sort(rows.astype(np.int64) * n + cols)
    starts = np.tile(np.flatnonzero(degree), 4)
    previous = starts.copy()
    current = starts.copy()
    walks = [starts]
    for step in range(15):
        following = np.empty_like(current)
        pending = np.arange(len(current))
        while pending.size:
            c = current[pending]
            idx = adj.indptr[c] + (rng.random(len(c)) * degree[c]).astype(int)
            dst = adj.indices[idx]
            if step:
                edge = previous[pending].astype(np.int64) * n + dst
                at = np.minimum(keys.searchsorted(edge), len(keys) - 1)
                # Previous node and its neighbors have weight 1; outward weight 1/2.
                accept = ((dst == previous[pending]) | (keys[at] == edge) |
                          (rng.random(len(c)) < .5))
            else:
                accept = np.ones(len(c), dtype=bool)
            following[pending[accept]] = dst[accept]
            pending = pending[~accept]
        walks.append(following)
        previous, current = current, following
    walks = np.asarray(walks, dtype=np.int32)
    counts = np.bincount(walks.ravel(), minlength=n).astype(np.float64) ** .75
    counts /= counts.sum()
    centers, contexts = [], []
    for offset in (1, 2):
        left, right = walks[:-offset].ravel(), walks[offset:].ravel()
        centers.extend([left, right])
        contexts.extend([right, left])
    centers, contexts = np.concatenate(centers), np.concatenate(contexts)
    dims, batch = 24, 192
    emb = rng.uniform(-.5/dims, .5/dims, (n, dims)).astype(np.float32)
    context = np.zeros_like(emb)
    order = rng.permutation(len(centers))
    for start in range(0, len(order), batch):
        # Minibatch gradients are accumulated per occurrence ("sum" reduction).
        sel = order[start:start+batch]
        a = centers[sel]
        targets = np.column_stack((contexts[sel], rng.choice(n, (len(a), 3), p=counts)))
        z = emb[a]
        target_z = context[targets]
        errors = -expit(np.einsum("bi,bki->bk", z, target_z))
        errors[:, 0] += 1
        lr = .025 * (1 - .9 * start / len(order))
        np.add.at(emb, a, lr * np.einsum("bk,bki->bi", errors, target_z))
        np.add.at(context, targets.ravel(), (lr * errors[:, :, None] * z[:, None, :]).reshape(-1, dims))
    return emb / np.maximum(np.linalg.norm(emb, axis=1, keepdims=True), 1e-12)


def normalized_adj(adj):
    looped = (adj + sparse.eye(adj.shape[0], dtype=np.float32)).tocsr()
    weights = 1 / np.sqrt(np.asarray(looped.sum(axis=1)).ravel())
    return looped.multiply(weights[:, None]).multiply(weights[None, :]).tocsr()


def gcn_scores(train, targets, seed):
    """Two trainable GCN convolutions and symmetric supervised edge decoder.

    Fit parameter weights on the earlier horizon's binary co-indexing labels.
    Applying weights to another graph requires only contemporaneous node features.
    """
    rng = np.random.default_rng(seed)
    scaled = normalized_adj(train.adj)
    feats = scaled @ train.node_features
    hidden, dims = 16, 8
    params = [rng.normal(0, .25, (feats.shape[1], hidden)), np.zeros(hidden),
              rng.normal(0, .2, (hidden, dims)), np.zeros(dims),
              rng.normal(0, .2, dims), rng.normal(0, .2, dims), np.zeros(1)]
    params = [p.astype(np.float32) for p in params]
    m = [np.zeros_like(p) for p in params]
    v = [np.zeros_like(p) for p in params]
    pos, neg = np.flatnonzero(train.y), np.flatnonzero(~train.y)
    if not len(pos) or not len(neg):
        raise ValueError("GCN training needs positive and negative examples")
    for t in range(1, 81):
        # Equal positive/negative mass; the later calibration fold estimates prevalence.
        selection = np.r_[pos, rng.choice(neg, size=len(pos), replace=len(neg)<len(pos))]
        a, b = train.pairs[selection].T
        w0, b0, w1, b1, product, linear, bias = params
        h = np.maximum(feats @ w0 + b0, 0)
        ah = scaled @ h
        z = ah @ w1 + b1
        za, zb = z[a], z[b]
        raw = (za * zb) @ product + (za + zb) @ linear + bias
        err = (expit(raw) - train.y[selection]) / len(a)
        dz = np.zeros_like(z)
        np.add.at(dz, a, err[:, None] * (zb * product + linear))
        np.add.at(dz, b, err[:, None] * (za * product + linear))
        dh = (scaled @ (dz @ w1.T)) * (h > 0)
        grad = [feats.T @ dh, dh.sum(0), ah.T @ dz, dz.sum(0),
                (za * zb).T @ err, (za + zb).T @ err, np.array([err.sum()])]
        for i, g in enumerate(grad):
            m[i] = .9 * m[i] + .1 * g
            v[i] = .999 * v[i] + .001 * g*g
            params[i] -= .008 * (m[i]/(1-.9**t)) / (np.sqrt(v[i]/(1-.999**t)) + 1e-8)
    scores = []
    for cohort in targets:
        normalized = normalized_adj(cohort.adj)
        h = np.maximum((normalized @ cohort.node_features) @ params[0] + params[1], 0)
        z = (normalized @ h) @ params[2] + params[3]
        a, b = cohort.pairs.T
        scores.append((z[a]*z[b]) @ params[4] + (z[a]+z[b]) @ params[5] + params[6])
    return scores


def transe(adj, pairs, seed):
    """Margin-trained TransE with one relation on both orientations of each edge.

    Uniform tail corruptions exclude loops and graph edges. Training is entirely
    unsupervised at each origin. The symmetric score averages both orientations.
    """
    rng = np.random.default_rng(seed)
    n, width = adj.shape[0], 24
    source, target = adj.nonzero()
    keys = np.sort(source.astype(np.int64)*n + target)
    # A fully connected source admits no negative tail corruption.
    keep = np.diff(adj.indptr)[source] < n-1
    source, target = source[keep], target[keep]
    if not len(source):
        raise ValueError("TransE needs at least one valid missing tail")
    emb = rng.normal(0, 1, (n,width)).astype(np.float32)
    emb /= np.linalg.norm(emb,axis=1,keepdims=True)
    rel = rng.normal(0,1,width).astype(np.float32)
    rel /= np.linalg.norm(rel)
    for _ in range(5):
        ids = rng.permutation(len(source))
        for batch in range(0,len(ids),384):
            sel = ids[batch:batch+384]
            src, dst = source[sel], target[sel]
            fake = rng.integers(n,size=len(sel))
            bad = np.arange(len(sel))
            while len(bad):
                fk = src[bad].astype(np.int64)*n+fake[bad]
                hit = keys[np.minimum(keys.searchsorted(fk),len(keys)-1)] == fk
                bad = bad[hit | (src[bad]==fake[bad])]
                fake[bad] = rng.integers(n,size=len(bad))
            p = emb[src]+rel-emb[dst]
            q = emb[src]+rel-emb[fake]
            # L2 distance, unit margin, unit-ball projection on touched entities.
            dp = np.maximum(np.linalg.norm(p,axis=1),1e-9)
            dq = np.maximum(np.linalg.norm(q,axis=1),1e-9)
            active = dp + 1 > dq
            gp = p[active]/dp[active,None]
            gq = q[active]/dq[active,None]
            src, dst, fake = src[active],dst[active],fake[active]
            lr = .025
            np.add.at(emb,src,-lr*(gp-gq))
            np.add.at(emb,dst,lr*gp)
            np.add.at(emb,fake,-lr*gq)
            rel -= lr * (gp-gq).sum(axis=0) / max(len(src),1)
            touched = np.unique(np.r_[src,dst,fake])
            emb[touched] /= np.maximum(np.linalg.norm(emb[touched],axis=1,keepdims=True),1)
    a,b = pairs.T
    diff = emb[a]-emb[b]
    return -.5*(np.linalg.norm(diff+rel,axis=1)+np.linalg.norm(-diff+rel,axis=1))


def enclosing_graphs(adj, pairs, seed):
    """Bound each induced one-hop enclosing subgraph to eight vertices.

    Sample up to two common and two exclusive neighbors per endpoint. Structural
    DRNL labels are computed in the sampled subgraph after removing the opposite
    endpoint. No future or held-out edge participates in the subgraph.
    """
    rng = np.random.default_rng(seed)
    n, size = adj.shape[0], 8
    rows, cols = adj.nonzero()
    keys = np.sort(rows.astype(np.int64)*n+cols)
    neighbors = [set(adj.indices[adj.indptr[i]:adj.indptr[i+1]]) for i in range(n)]

    def draw(pool, limit=2):
        if len(pool) <= limit:
            return sorted(pool)
        ordered = sorted(pool)
        return [ordered[i] for i in rng.choice(len(ordered),size=limit,replace=False)]

    def distances(edges, start, remove):
        edges = edges.copy()
        edges[:,remove,:] = False
        edges[:,:,remove] = False
        distance = np.full(edges.shape[:2],size,np.int8)
        distance[:,start] = 0
        current = distance==0
        for level in range(1,size):
            current = (np.any(current[:,:,None] & edges,axis=1)) & (distance==size)
            distance[current] = level
            if not np.any(current):
                break
        return distance

    all_A, all_labels = [], []
    for part in np.array_split(pairs,max(1,len(pairs)//2048)):
        nodes = np.full((len(part),size),-1,dtype=np.int32)
        for i,(a,b) in enumerate(part):
            na,nb = neighbors[a],neighbors[b]
            common = na & nb
            keep = [a,b] + draw(common) + draw(na-common) + draw(nb-common)
            nodes[i,:len(keep)] = keep
        ids = nodes[:,:,None].astype(np.int64)*n+nodes[:,None,:]
        valid = nodes >= 0
        edges = (keys[np.minimum(keys.searchsorted(ids),len(keys)-1)] == ids)
        edges &= valid[:,:,None] & valid[:,None,:]
        da,db = distances(edges,0,1),distances(edges,1,0)
        total = da.astype(np.int16)+db
        half = total//2
        labels = 1 + np.minimum(da,db) + half*(half+total%2-1)
        labels[(da==size)|(db==size)] = 0
        labels[:,:2] = 1
        # Each unpadded graph has self loops; padded vertices remain zero.
        edges |= np.eye(size,dtype=bool)[None,:,:] & valid[:,:,None]
        all_A.append(edges)
        all_labels.append(labels.astype(np.uint8))
    return np.concatenate(all_A), np.concatenate(all_labels)


def subgraph_scores(train, targets, seed):
    """SEAL-family structural classifier, two GCN layers and masked mean pooling.

    This intentionally uses bounded one-hop subgraphs and mean readout instead of
    claiming a reproduction of the SEAL paper's tuned DGCNN and SortPooling.
    """
    rng = np.random.default_rng(seed)
    classes, width = 16, 12
    table = np.eye(classes,dtype=np.float32)
    params = [rng.normal(0,.25,(classes,width)),np.zeros(width),
              rng.normal(0,.25,(width,width)),np.zeros(width),
              rng.normal(0,.25,width),np.zeros(1)]
    params = [p.astype(np.float32) for p in params]
    m = [np.zeros_like(p) for p in params]
    v = [np.zeros_like(p) for p in params]

    def forward(dataset, indices):
        adjacency, labels = dataset.local
        a = adjacency[indices]
        valid = np.diagonal(a,axis1=1,axis2=2)
        norm = 1/np.sqrt(np.maximum(a.sum(axis=2),1).astype(np.float32))
        a = a.astype(np.float32)*norm[:,:,None]*norm[:,None,:]
        encoded = table[np.minimum(labels[indices],classes-1)]
        x = a @ encoded
        h = np.maximum(x @ params[0] + params[1],0)
        u = a @ h
        z = np.maximum(u @ params[2] + params[3],0)
        pool = valid / np.maximum(valid.sum(axis=1,keepdims=True),1).astype(np.float32)
        read = np.einsum("bi,bij->bj",pool,z)
        return read @ params[4] + params[5], (a,x,h,u,z,pool,read)

    pos,neg = np.flatnonzero(train.y),np.flatnonzero(~train.y)
    for t in range(1,241):
        ids = np.r_[rng.choice(pos,size=96),rng.choice(neg,size=96)]
        raw,(a,x,h,u,z,pool,read) = forward(train,ids)
        err = (expit(raw)-train.y[ids])/len(ids)
        dz = (err[:,None,None]*pool[:,:,None]*params[4]) * (z>0)
        dh = (a @ (dz @ params[2].T))*(h>0)
        grads = [x.reshape(-1,classes).T @ dh.reshape(-1,width), dh.sum(axis=(0,1)),
                 u.reshape(-1,width).T @ dz.reshape(-1,width), dz.sum(axis=(0,1)),
                 read.T @ err,np.array([err.sum()])]
        for i,g in enumerate(grads):
            m[i] = .9*m[i] + .1*g
            v[i] = .999*v[i] + .001*g*g
            params[i] -= .006 * (m[i]/(1-.9**t)) / (np.sqrt(v[i]/(1-.999**t))+1e-8)
    results=[]
    for dataset in targets:
        sections = np.array_split(np.arange(len(dataset.y)),max(1,len(dataset.y)//2048))
        results.append(np.concatenate([forward(dataset,idx)[0] for idx in sections]))
    return results
