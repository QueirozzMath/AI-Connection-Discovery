"""All feasible pairwise swaps at equal rank, with exactly preserved target exposure."""

import csv
import gzip
import json

import numpy as np
from atlas_trial import DATA, OUT, N, period


def swap(eligible, future, picks, other=None):
    n, k = picks.shape
    ii = np.arange(n)
    allowed = eligible.copy()
    allowed[ii[:, None], picks] = False
    tot = orig = cross = 0
    slots = 0
    if other is not None:
        common = eligible.copy()
        common[ii[:, None], other] = False
    for rank, p in enumerate(picks.T):
        can = allowed[:, p]
        valid = can & can.T
        if other is not None:
            possible = common[:, other[:, rank]]
            valid &= possible & possible.T
        y = future[:, p]
        weights = valid.sum(axis=1)
        slots += int((weights > 0).sum())
        tot += int(weights.sum())
        orig += int(np.dot(weights, y.diagonal().astype(int)))
        cross += int((valid & y).sum())
    assert tot % 2 == 0 and tot <= n * (n - 1) * k
    return dict(slots=slots, pairs=tot // 2, original=orig, swapped=cross)


def run():
    q = rows = eligible = None
    past = np.eye(N, dtype=bool)
    result = []
    for meta in json.loads((DATA / "manifest.json").read_text())["periods"]:
        if not meta["nodes"]:
            continue
        y = meta["start"]
        f, x = period(meta)
        if 1970 <= y <= 2010:
            future = x[q].toarray() > 0
            for k in (
                "freq",
                "emb",
                "ra",
                "graph",
                "fe",
                "ge",
                "freq10",
                "emb10",
                "ra10",
                "graph10",
                "fe10",
                "ge10",
            ):
                picks = np.array([r["picks"][k] for r in rows])
                assert eligible[np.arange(len(q))[:, None], picks].all()
                result.append(
                    dict(year=y - 10, policy=k, **swap(eligible, future, picks))
                )
            print(y - 10, result[-1], flush=True)
        if y == 2010:
            break
        for a in np.flatnonzero(f):
            past[a, x.indices[x.indptr[a] : x.indptr[a + 1]]] = True
        if y >= 1960:
            rows = list(map(json.loads, gzip.open(OUT / f"{y}.jsonl.gz")))
            q = np.array([r["a"] for r in rows])
            eligible = ~past[q] & (f > 0)
            assert np.array_equal(eligible.sum(1), [r["n"] for r in rows])
    with (OUT / "swaps.csv").open("w") as out:
        writer = csv.DictWriter(out, fieldnames=list(result[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(result)


if __name__ == "__main__":
    run()
