"""Export the primary shortlists with dated bilateral witnesses, without outcomes."""

import argparse
import csv
import gzip
import json
from pathlib import Path

import numpy as np
from evaluate_temporal import TEST_CUTOFFS, load, snapshot
from gap_trial import embed, fit, priority
from path_trial import CORPUS, OUT, VOCAB


def portfolio(directory):
    data = load(CORPUS, VOCAB)
    with gzip.open(CORPUS, "rt") as f:
        records = list(map(json.loads, f))
    ids = sorted({u for r in records for u, *_ in r["mesh"] if u.startswith("D")})
    with gzip.open(VOCAB, "rt") as f:
        labels = {u: name for u, name, *_ in json.load(f)["descriptors"]}
    vec = embed([labels[u] for u in ids], directory)
    expected = json.loads((OUT / "gap_trial.json").read_text())["rows"]
    prior = None
    for year in (2002, *TEST_CUTOFFS):
        pairs, y, x, s = snapshot(data, year, 80000, 17, return_features=True)
        cos = np.concatenate(
            [
                np.einsum("ij,ij->i", vec[a], vec[c])
                for a, c in (p.T for p in np.array_split(pairs, 80))
            ]
        )
        hybrid = np.column_stack((x, cos))
        if prior is not None:
            mu, sd = fit(prior, hybrid, year)
            score = priority(mu, sd, cos, s)
            top = np.argsort(-score, kind="stable")[:100]
            target = next(r for r in expected if r["year"] == year)["methods"][
                "priority"
            ]
            assert int((s[top] > 0).sum()) == target["grounded"]
            assert np.isclose((1 - cos[top]).mean(), target["gap"])
            past = data[1][data[0] <= year]
            pmids = np.array([r["pmid"] for r in records if r["year"] <= year])
            nodes = np.flatnonzero(np.asarray(past.sum(axis=0)).ravel() >= 12)
            incidence = past[:, nodes].tocsc()
            counts = (incidence.T @ incidence).tocsr()
            degrees = np.diff(counts.indptr) - 1
            specific = data[2][nodes] & (degrees <= np.quantile(degrees, 0.9))
            for rank, i in enumerate(top, 1):
                a, c = np.searchsorted(nodes, pairs[i])
                assert counts[a, c] == 0
                valid = np.flatnonzero(
                    (counts[a].toarray()[0] >= 2) & (counts[c].toarray()[0] >= 2)
                )
                b = min(valid, key=lambda k: (not specific[k], degrees[k], k))
                assert specific[b] == (s[i] > 0)

                def articles(j):
                    return pmids[
                        incidence[:, j].multiply(incidence[:, b]).nonzero()[0]
                    ][:2]

                left, right = articles(a), articles(c)
                assert len(set([*left, *right])) == 4
                u, v, w = [ids[nodes[j]] for j in (a, b, c)]
                yield dict(
                    cutoff=year,
                    rank=rank,
                    A=u,
                    A_name=labels[u],
                    B=v,
                    B_name=labels[v],
                    C=w,
                    C_name=labels[w],
                    strict=bool(specific[b]),
                    score=score[i],
                    mean=mu[i],
                    sd=sd[i],
                    cosine=cos[i],
                    ra=x[i, 2],
                    AB1=left[0],
                    AB2=left[1],
                    BC1=right[0],
                    BC2=right[1],
                )
        prior = hybrid, y


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", type=Path, default=Path("../models"))
    rows = list(portfolio(parser.parse_args().dir))
    with (OUT / "gap_portfolio.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
