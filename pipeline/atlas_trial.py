"""Evaluate all active MeSH targets for uniform queries, using the public MESH1 release."""

import ctypes
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer

DATA = Path("../decade-release")
OUT = Path("research/results/atlas")
OUT.mkdir(exist_ok=True, parents=True)
REV = "8e417b1a6c4d9250e38edc0fb487cbcca2edde5137aec43ba960b8e36c50a267"


def read(p):
    with gzip.open(DATA / p) as stream:
        return json.load(stream)


vocab = read("dictionary.json.gz")
assert vocab["revision"] == REV
ids, labels = map(np.array, zip(*vocab["descriptors"]))
N = len(ids)
assert N == 31110


def unpack(buf):
    # The largest count in this release fits in four 7-bit chunks.
    x = np.frombuffer(buf, dtype=np.uint8)
    ends = np.flatnonzero(x < 128)
    starts = np.r_[0, ends[:-1] + 1]
    sizes = ends - starts + 1
    assert sizes.max() <= 4 and ends[-1] == len(x) - 1
    vals = (x[starts] & 127).astype(np.int32)
    for j in range(1, sizes.max()):
        m = sizes > j
        vals[m] |= (x[starts[m] + j].astype(np.int32) & 127) << (7 * j)
    return vals


def period(info):
    slug = f"{info['start']}-{info['end']}"
    path = Path("periods") / (slug + ".json.gz")
    assert hashlib.sha256((DATA / path).read_bytes()).hexdigest() == info["sha256"]
    meta = read(path)
    assert meta["revision"] == REV
    f = np.zeros(N, np.int32)
    d = np.zeros_like(f)
    i, freq, degree = np.array(meta["nodes"]).T
    f[i] = freq
    d[i] = degree
    p = np.r_[0, np.cumsum(d)].astype(np.int32)
    assert p[-1] == 2 * info["edges"]
    col = np.full(p[-1], -1, np.int32)
    w = np.zeros_like(col)
    prefix = f"MESH1:{REV}:{slug}:".encode()
    for bucket in meta["buckets"]:
        raw = gzip.decompress((DATA / "rows" / slug / f"{bucket}.bin.gz").read_bytes())
        assert raw.startswith(prefix)
        v = unpack(raw[len(prefix) :])
        l, r = v[:2]
        assert l == 128 * bucket and r == min(l + 128, N)
        at = 2
        for a in range(l, r):
            m = v[at]
            assert m == d[a]
            at += 1
            sl = slice(p[a], p[a + 1])
            col[sl] = v[at : at + m].cumsum() - 1
            w[sl] = v[at + m : at + 2 * m]
            at += 2 * m
        assert at == len(v)
    assert col.min() >= 0 and col.max() < N and w.min() > 0
    mat = csr_matrix((w, col, p), shape=(N, N))
    assert mat.has_canonical_format and not mat.diagonal().any()
    return f, mat


def features(q, x, f):
    lib = ctypes.CDLL("../atlas_score.so")
    fun = lib.score
    fun.argtypes = (
        [ctypes.c_int] + [ctypes.c_void_p] * 5 + [ctypes.c_int] + [ctypes.c_void_p] * 3
    )
    fun.restype = None
    shape = (len(q), N)
    z = [np.zeros(shape, t) for t in (float, float, np.int32)]
    inputs = (q, x.indptr, x.indices, x.data, f)
    assert all(t.dtype == np.int32 and t.flags.c_contiguous for t in inputs)
    assert (
        x.shape == (len(f), len(f))
        and len(f) <= N
        and q.min() >= 0
        and q.max() < len(f)
    )
    assert len(q) * N <= np.iinfo(np.int32).max and np.all(f[x.indices] > 0)
    fun(len(q), *[t.ctypes.data for t in inputs], N, *[t.ctypes.data for t in z])
    return z


def rank(x):
    order = np.argsort(-x, kind="stable")
    ranks = np.empty(len(x), np.int32)
    ranks[order] = np.arange(1, len(x) + 1)
    return ranks


def simulate(year, q, f, x, seen, E, T):
    rng = np.random.default_rng(year + 701)
    ra, g, b = features(q, x, f)
    cos = E[q] @ E.T
    lex = (T[q] @ T.T).toarray()
    for i, a in enumerate(q):
        # Include targets without common neighbors. One tie permutation for all policies.
        c = rng.permutation(np.flatnonzero((f > 0) & ~seen[i] & (np.arange(N) != a)))
        e = rank(cos[i, c])
        s = rank(g[i, c])
        p = rank(f[c])

        def rr(z):
            return 1 / (60 + z)

        scores = {
            "random": np.arange(1, len(c) + 1),
            "lex": rank(lex[i, c]),
            "emb": e,
            "freq": p,
            "ra": rank(ra[i, c]),
            "graph": s,
            "fe": rank(rr(p) + rr(e)),
            "ge": rank(rr(s) + rr(e)),
        }
        # Greedy global cap variants share the same query order and candidate pool.
        yield a, c, scores, cos[i], b[i], g[i]


def run():
    cache = Path("../mesh-emb.npy")
    if not cache.exists():
        from gap_trial import embed

        np.save(cache, embed(labels, Path("../models")))
    E = np.load(cache)
    assert E.shape == (N, 384) and np.allclose(np.linalg.norm(E, axis=1), 1)
    T = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5)).fit_transform(labels)
    manifest = json.loads((DATA / "manifest.json").read_text())
    assert manifest["revision"] == REV
    past = np.zeros((N, N), bool)
    previous = None
    for meta in manifest["periods"]:
        y = meta["start"]
        if not meta["nodes"]:
            continue
        f, x = period(meta)
        print(y, x.nnz // 2, flush=True)
        if previous is not None:
            with gzip.GzipFile(OUT / f"{y - 10}.jsonl.gz", "wb", mtime=0) as out:
                for record in previous:
                    a = record["a"]
                    future = x.getrow(a).toarray()[0]
                    record["positives"] = int(
                        np.count_nonzero(future[record.pop("pool")])
                    )
                    for row in record["detail"].values():
                        row.append(int(future[row[0]]))
                    out.write(
                        (json.dumps(record, separators=(",", ":")) + "\n").encode()
                    )
            previous = None
        if y >= 2020:
            break
        for a in np.flatnonzero(f):
            past[a, x.indices[x.indptr[a] : x.indptr[a + 1]]] = True
        if y < 1960:
            continue
        q = (
            np.random.default_rng(2027 + y)
            .choice(np.flatnonzero(f), 1024, replace=False)
            .astype(np.int32)
        )
        previous = []
        caps = {k: np.zeros(N, int) for k in ("graph", "emb", "freq", "ge", "fe", "ra")}
        for a, c, ranks, cos, b, g in simulate(y, q, f, x, past[q], E, T):
            assert len(c) >= 10
            picks = {}
            for k, r in ranks.items():
                top = np.argpartition(r, 9)[:10]
                top = top[np.argsort(r[top])]
                picks[k] = c[top].tolist()
                if k in caps:
                    rc = np.where(caps[k][c] < 10, r, N + 1)
                    top = np.argpartition(rc, 9)[:10]
                    assert max(rc[top]) <= N
                    cap = c[top[np.argsort(rc[top])]]
                    caps[k][cap] += 1
                    picks[k + "10"] = cap.tolist()
            union = sorted(set(sum(picks.values(), [])))
            inv = np.empty(N, int)
            inv[c] = np.arange(len(c))
            detail = {
                t: [
                    t,
                    int(f[t]),
                    round(float(cos[t]), 7),
                    int(b[t]),
                    float(g[t]),
                    *[int(ranks[k][inv[t]]) for k in ("graph", "emb", "freq")],
                ]
                for t in union
            }
            previous.append(
                dict(
                    a=int(a),
                    freq=int(f[a]),
                    n=len(c),
                    pool=c.astype(np.int32),
                    picks=picks,
                    detail=detail,
                )
            )
        print("ranked", y, len(q), sum(t["n"] for t in previous), flush=True)
    assert previous is None


if __name__ == "__main__":
    run()
