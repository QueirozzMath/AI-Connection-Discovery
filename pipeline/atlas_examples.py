"""Recheck the two illustrations against source PMID projections, outside the ranker."""

import json
from pathlib import Path

import duckdb

db = duckdb.connect(config={"threads": 1, "memory_limit": "1GB"})
data = "../atlas-2026/batches/*.parquet"
print(
    db.execute("DESCRIBE SELECT * FROM read_parquet(?)", [data]).fetchall(), flush=True
)
records = db.execute(
    """
SELECT pmid, year, mesh FROM read_parquet(?)
WHERE (year<=1979 AND list_contains(mesh,7992))
   OR (year<=2019 AND list_contains(mesh,16746))
ORDER BY year,pmid
""",
    [data],
).fetchall()
cases = []
for a, g, e, y, golds in [
    (7992, 12577, 7997, 1960, (2, 0)),
    (16746, 15331, 65246, 2000, (0, 24)),
]:
    for c, count in zip((g, e), golds):
        hits = [(p, t) for p, t, m in records if a in m and c in m and t <= y + 19]
        assert len(hits) == len(set(p for p, _ in hits)) == count and all(
            t >= y + 10 for _, t in hits
        )
        cases.append(dict(origin=y, source=a, target=c, pmids=hits))
print(cases)
Path("research/results/atlas/examples.json").write_text(
    json.dumps(cases, indent=2) + "\n"
)
