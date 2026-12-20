"""Exploratory diagnostics of sparse queries using only saved lists."""

import csv
import gzip
import json
from pathlib import Path

OUT = Path("research/results/atlas")
groups = ["one", "2-9", "10-99", "100-999", "1000+", "all"]
rows = []
for group in groups:
    rows.append(
        dict(
            group=group,
            n=0,
            without_support=0,
            emb=0,
            freq=0,
            ra=0,
            graph=0,
            ge=0,
            fallback_ra=0,
            fallback_emb=0,
            fallback_freq=0,
        )
    )
for year in range(1960, 2010, 10):
    with gzip.open(OUT / f"{year}.jsonl.gz") as f:
        for r in map(json.loads, f):
            j = sum(r["freq"] >= x for x in [2, 10, 100, 1000])
            no_bridge = r["detail"][str(r["picks"]["graph"][0])][3] == 0
            if j == 0:
                assert no_bridge and r["picks"]["graph"] == r["picks"]["random"]
            for summary in (rows[j], rows[-1]):
                summary["n"] += 1
                summary["without_support"] += int(no_bridge)
                for policy in list(summary)[3:]:
                    k = policy
                    if k.startswith("fallback"):
                        k = k.split("_")[1] if no_bridge else "graph"
                    summary[policy] += sum(
                        r["detail"][str(t)][-1] > 0 for t in r["picks"][k]
                    )
with (OUT / "strata.csv").open("w") as f:
    w = csv.DictWriter(f, fieldnames=rows[0].keys(), lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
for r in rows:
    print(
        r["group"],
        r["n"],
        r["without_support"],
        *[round(10 * r[k] / r["n"], 2) for k in list(r)[3:]],
    )
