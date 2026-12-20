"""Summarize saved receipts without loading models or PubMed."""

import csv
import gzip
import json
from collections import Counter
from pathlib import Path

import numpy as np
from scipy.stats import binomtest

OUT = Path("research/results/atlas")


def dump(file, rows):
    with (OUT / file).open("w") as f:
        wr = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        wr.writeheader()
        wr.writerows(rows)


def draws():
    rng = np.random.default_rng(27)
    indices = rng.integers(1024, size=(4000, 5, 1024))
    indices += np.arange(5)[None, :, None] * 1024
    return (
        np.array(
            [np.bincount(row.ravel(), minlength=5120) for row in indices], dtype=float
        )
        / 5120
    )


def ci(delta, weights):
    vals = weights @ delta.ravel()
    return np.round([delta.mean(), *np.quantile(vals, [0.025, 0.975])], 5).tolist()


def report():
    stats = []
    diffs = []
    history = {}
    tasks = {}
    for year in range(1960, 2020, 10):
        with gzip.open(OUT / f"{year}.jsonl.gz") as f:
            rows = list(map(json.loads, f))
        assert len(rows) == 1024 and len(set(r["a"] for r in rows)) == 1024
        tasks[year] = {r["a"]: r for r in rows}
        history[year] = {}
        for policy in rows[0]["picks"]:
            target = np.array([r["picks"][policy] for r in rows])
            detail = np.array(
                [[r["detail"][str(t)] for t in r["picks"][policy]] for r in rows]
            )
            y = detail[:, :, -1]
            hit = y > 0
            exposure = np.bincount(target.ravel())
            assert not policy.endswith("10") or exposure.max() <= 10
            history[year][policy] = np.column_stack(
                [
                    hit.mean(1),
                    (y >= 2).mean(1),
                    hit[:, 0],
                    hit[:, :5].mean(1),
                    hit.any(1),
                ]
            )
            stats.append(
                dict(
                    year=year,
                    policy=policy,
                    queries=len(rows),
                    candidates=sum(r["n"] for r in rows),
                    positives=sum(r["positives"] for r in rows),
                    hits=hit.sum(),
                    repeatHits=(y >= 2).sum(),
                    hits1=hit[:, 0].sum(),
                    hits5=hit[:, :5].sum(),
                    covered=hit.any(1).sum(),
                    supported=(detail[:, :, 3] > 0).sum(),
                    unique=(exposure > 0).sum(),
                    most=exposure.max(),
                    distinctHits=len(set(target[hit])),
                    meanCos=detail[:, :, 2].mean(),
                    medianFrequency=np.median(detail[:, :, 1]),
                )
            )
        print(
            year,
            [
                f"{r['policy']} {r['hits']}/{r['unique']}"
                for r in stats
                if r["year"] == year
            ],
            flush=True,
        )
    dump("periods.csv", stats)
    if len(history) < 6:
        return
    weights = draws()
    for one, two in [
        ("graph", "emb"),
        ("graph", "ra"),
        ("graph", "freq"),
        ("ge", "fe"),
        ("ge", "graph"),
        ("ge10", "fe10"),
        ("graph10", "emb10"),
        ("graph10", "freq10"),
        ("graph10", "ra10"),
        ("ge10", "graph10"),
        ("graph10", "graph"),
        ("ge10", "ge"),
        ("fe10", "emb10"),
        ("ra", "freq"),
    ]:
        delta = np.array(
            [history[y][one] - history[y][two] for y in range(1960, 2010, 10)]
        )
        for j, key in enumerate(["p10", "repeat", "p1", "p5", "covered"]):
            diff, lo, hi = ci(delta[:, :, j], weights)
            diffs.append(
                dict(first=one, second=two, metric=key, diff=diff, lower=lo, upper=hi)
            )
    dump("contrasts.csv", diffs)
    agent_summary(tasks)


def agent_summary(tasks):
    tool = []
    for model in ("smol", "qwen"):
        records = [
            json.loads(s) for s in (OUT / f"{model}.jsonl").read_text().splitlines()
        ]
        if len(records) != 320:
            raise ValueError(
                f"{model} incomplete, expected 320 rows, received {len(records)}"
            )
        selected = []
        for year in range(1960, 2010, 10):
            eligible = [
                r
                for r in tasks[year].values()
                if r["picks"]["graph"][0] != r["picks"]["emb"][0]
                and r["detail"][str(r["picks"]["graph"][0])][3] > 0
            ]
            selected.extend((year, r["a"]) for r in eligible[:8])
        by = {}
        for i, r in enumerate(records):
            assert (r["year"], r["a"]) == selected[i // 8]
            assert r["tokens"] <= 192
            for decision, margin in [("draft", "margin"), ("final", "finalMargin")]:
                assert np.isfinite(r[margin]) and r[margin] != 0
                assert r[decision] == ("A" if r[margin] > 0 else "B")
            key = (r["year"], r["a"])
            ref = tasks[key[0]][key[1]]
            assert (
                ref["picks"]["graph"][0] == r["g"] and ref["picks"]["emb"][0] == r["e"]
            )
            hit = [int(ref["detail"][str(r[k])][-1] > 0) for k in ["g", "e"]]
            by.setdefault(key, dict(y=hit))[r["arm"], r["reverse"]] = r
        assert len(by) == 40 and all(len(task) == 9 for task in by.values())
        assert all(
            len(
                set(
                    t[k, rev]["tokens"] for k in ("names", "embedding", "graph", "both")
                )
            )
            == 1
            for t in by.values()
            for rev in (False, True)
        )
        y = np.array([t["y"] for t in by.values()])
        print("outcomes", model, Counter(map(tuple, y.tolist())))
        if model == "smol":
            dump(
                "choices.csv",
                [
                    dict(
                        year=key[0],
                        anchor=key[1],
                        graphHit=v["y"][0],
                        embeddingHit=v["y"][1],
                    )
                    for key, v in by.items()
                ],
            )
        for stage, margin in [("draft", "margin"), ("final", "finalMargin")]:
            base = None
            for k in ("names", "embedding", "graph", "both"):
                m = np.array(
                    [[t[k, v][margin] for v in (False, True)] for t in by.values()]
                )
                assert np.all(m[:, 0] != m[:, 1])
                pred = (m[:, 1] > m[:, 0]).astype(int)
                h = y[np.arange(len(y)), pred]
                if base is None:
                    base = h
                win = int((h > base).sum())
                loss = int((h < base).sum())
                tool.append(
                    dict(
                        model=model,
                        stage=stage,
                        arm=k,
                        hits=h.sum(),
                        graphPicks=(pred == 0).sum(),
                        chooseA=(m > 0).sum(),
                        consistent=(np.sign(m[:, 0]) != np.sign(m[:, 1])).sum(),
                        wins=win,
                        losses=loss,
                        p=binomtest(win, win + loss).pvalue if win + loss else 1.0,
                        tokens=sum(
                            t[k, v]["tokens"]
                            for t in by.values()
                            for v in (False, True)
                        ),
                    )
                )
    if tool:
        dump("agents.csv", tool)


if __name__ == "__main__":
    import sys

    if "--agents" in sys.argv:
        tasks = {}
        for year in range(1960, 2010, 10):
            with gzip.open(OUT / f"{year}.jsonl.gz") as f:
                tasks[year] = {r["a"]: r for r in map(json.loads, f)}
        agent_summary(tasks)
    else:
        report()
