"""Independent data/score checks. Run from repository root."""

import csv
import gzip
import json

import numpy as np
from atlas_swap import swap
from atlas_trial import DATA, OUT, N, features, period, rank
from scipy.sparse import csr_matrix


def test_graph():
    w = csr_matrix(
        np.asarray([[0, 2, 3, 0], [2, 0, 0, 4], [3, 0, 0, 1], [0, 4, 1, 0]], np.int32)
    )
    ra, g, b = features(np.array([0], np.int32), w, np.array([5, 7, 6, 8], np.int32))
    assert ra[0, 3] == 1 and b[0, 3] == 1 and np.isclose(g[0, 3], np.sqrt(8) / 7)
    assert rank(np.array([2, 3, 3])).tolist() == [3, 1, 2]


def check():
    test_graph()
    historical = {}
    ceiling = []
    matched = []
    for y in range(1960, 2020, 10):
        with gzip.open(OUT / f"{y}.jsonl.gz") as f:
            rows = list(map(json.loads, f))
            assert len(rows) == len(set(r["a"] for r in rows)) == 1024
            for r in rows:
                for v in r["picks"].values():
                    assert len(set(v)) == len(v) == 10 and r["a"] not in v
                assert all(d[0] == int(k) for k, d in r["detail"].items())
            for k in rows[0]["picks"]:
                if k.endswith("10"):
                    assert (
                        np.bincount([t for r in rows for t in r["picks"][k]]).max()
                        <= 10
                    )
            historical[y] = rows
    eligible = popular = None
    past = np.zeros((N, N), bool)
    for meta in json.loads((DATA / "manifest.json").read_text())["periods"]:
        if not meta["nodes"]:
            continue
        y = meta["start"]
        f, x = period(meta)
        if y - 10 in historical:
            if y <= 2010:
                rows = historical[y - 10]
                q = np.array([r["a"] for r in rows])
                valid = np.stack([eligible[a] for a in q])
                label = x[q].toarray() > 0
                for one, two in [("graph", "emb"), ("emb", "graph")]:
                    first, second = [
                        np.array([r["picks"][k] for r in rows]) for k in (one, two)
                    ]
                    matched.append(
                        dict(
                            year=y - 10, policy=one, **swap(valid, label, first, second)
                        )
                    )
                assert matched[-1]["pairs"] == matched[-2]["pairs"]
            retained = pool = inside = positive = 0
            for r in historical[y - 10]:
                a = r["a"]
                future = x.getrow(a).toarray()[0]
                assert all(future[t] == count for t, *_, count in r["detail"].values())
                assert (future[eligible[a]] > 0).sum() == r["positives"]
                potential = eligible[a] & popular & popular[a]
                retained += int(np.count_nonzero(future[potential]))
                inside += int(potential.sum())
                pool += r["n"]
                positive += r["positives"]
            ceiling.append(
                dict(
                    year=y - 10,
                    candidates=pool,
                    retained=inside,
                    positives=positive,
                    retainedPositive=retained,
                )
            )
        if y == 2020:
            break
        for a in np.flatnonzero(f):
            past[a, x.indices[x.indptr[a] : x.indptr[a + 1]]] = True
        if y < 1960:
            continue
        popular = np.zeros(N, bool)
        popular[np.argsort(-f, kind="stable")[:1200]] = True
        eligible = {}
        for j, r in enumerate(historical[y]):
            a = r["a"]
            valid = (f > 0) & ~past[a]
            valid[a] = False
            eligible[a] = valid
            assert valid.sum() == r["n"] and f[a] == r["freq"]
            assert all(valid[t] and f[t] == ft for t, ft, *_ in r["detail"].values())
            if j < 8:
                left = x.getrow(a).toarray()[0].astype(float)
                weights = np.divide(
                    np.sqrt(left) * (left >= 2), f, out=np.zeros_like(left), where=f > 0
                )
                # Sparse linear algebra alternative for a small subset
                sub = x[weights > 0].astype(float)
                sub.data = np.sqrt(sub.data) * (sub.data >= 2)
                s = np.asarray(weights[weights > 0] @ sub).ravel()
                assert np.allclose(
                    [s[t] for t, *_ in r["detail"].values()],
                    [v[4] for v in r["detail"].values()],
                )
                assert s[r["picks"]["graph"][0]] >= s[valid].max() - 1e-9
        print(y, "checked", flush=True)
    with (OUT / "ceiling.csv").open("w") as out:
        writer = csv.DictWriter(out, fieldnames=list(ceiling[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(ceiling)
    with (OUT / "matched.csv").open("w") as out:
        writer = csv.DictWriter(out, fieldnames=list(matched[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(matched)
    print("OK")


if __name__ == "__main__":
    check()
