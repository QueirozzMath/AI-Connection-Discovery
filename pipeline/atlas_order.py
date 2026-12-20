"""Independent cross-check of logit orientation and sensitivity to review."""

import csv
import json
from pathlib import Path

out = Path("research/results/atlas")
summary = list(csv.DictReader((out / "agents.csv").open()))
tasks = list(csv.DictReader((out / "choices.csv").open()))
results = []
for model in ["smol", "qwen"]:
    raw = list(map(json.loads, (out / f"{model}.jsonl").read_text().splitlines()))
    for j, arm in enumerate(["names", "embedding", "graph", "both"]):
        starts = ends = wins = losses = 0
        for i, task in enumerate(tasks):
            pair = raw[8 * i + j], raw[8 * i + j + 4]
            assert all(
                r["arm"] == arm
                and r["reverse"] == bool(v)
                and r["a"] == int(task["anchor"])
                for v, r in enumerate(pair)
            )
            hit = {"g": int(task["graphHit"]), "e": int(task["embeddingHit"])}
            states = []
            for stage, key in [("draft", "margin"), ("final", "finalMargin")]:
                signed = 0
                for v, record in enumerate(pair):
                    source = "eg"[record[stage] == "AB"[v]]
                    signed += abs(record[key]) * (1 if source == "g" else -1)
                    if stage == "draft":
                        starts += hit[source]
                    else:
                        ends += hit[source]
                states.append(hit["g" if signed > 0 else "e"])
            wins += states[1] > states[0]
            losses += states[1] < states[0]
        a, b = [
            int(r["hits"]) for r in summary if r["arm"] == arm and r["model"] == model
        ]
        assert b - a == wins - losses
        results.append(
            dict(
                model=model,
                arm=arm,
                draftRawHits=starts,
                finalRawHits=ends,
                reviewWins=wins,
                reviewLosses=losses,
            )
        )
with (out / "order.csv").open("w") as f:
    writer = csv.DictWriter(f, fieldnames=list(results[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(results)
