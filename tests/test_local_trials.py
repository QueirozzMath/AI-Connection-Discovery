"""Offline checks. No model weights or remote calls required."""

import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
from agent_probe import prompt, summarize
from check_agents import grounding
from path_trial import OUT


class TrialTests(unittest.TestCase):
    def test_blind_pairing(self):
        cases = json.loads((OUT / "agent_cases.json").read_text())
        self.assertEqual(len(cases), 48)
        self.assertEqual(sum(c["answer"] == "A" for c in cases), 24)
        for case in cases:
            text, graph = (prompt(case, g) for g in (False, True))
            self.assertNotIn("[MeSH:", text)
            self.assertEqual(graph.count("[MeSH:"), 6)
            for title, _ in case["lines"]:
                self.assertIn(title, text)
                self.assertIn(title, graph)
            for i, option in enumerate("AB"):
                self.assertEqual(
                    case["choices"][i] == case["target"], option == case["answer"]
                )
                strong = all(
                    sum(option in tags for _, tags in case["lines"][j::2]) >= 2
                    for j in (0, 1)
                )
                self.assertEqual(strong, option == case["answer"])

    def test_unsupported_explanation(self):
        case = dict(
            lines=[("L1", "A"), ("R1", "A"), ("L2", "A"), ("R2", "A"), ("R3", "B")]
        )
        for text, ok in [
            ("L1, L2, R1, R2", True),
            ("L1 L2 R1 R2 R3", False),
            ("L1 L1 R1 R2", False),
            ("L1 L2 R1 R2 L7", False),
        ]:
            self.assertEqual(
                grounding(case, dict(draft="A", rationale=text))["complete"], ok
            )

    def test_outcomes(self):
        cases = json.loads((OUT / "agent_cases.json").read_text())
        for model in ("qwen", "smol"):
            data = json.loads((OUT / f"agent_{model}.json").read_text())
            self.assertEqual(data["summary"], summarize(cases, data["rows"]))
            self.assertTrue(
                all(
                    np.isfinite(r["margin"]) and r["rationaleTokens"] <= 24
                    for r in data["rows"]
                )
            )

    def test_gap_bounds(self):
        for suffix in ("", "_31", "_53"):
            data = json.loads((OUT / f"gap_trial{suffix}.json").read_text())
            self.assertEqual(
                [r["year"] for r in data["rows"]], [2006, 2010, 2014, 2018]
            )
            for row in data["rows"]:
                for m in row["methods"].values():
                    self.assertTrue(
                        0 <= m["groundedHits"] <= min(m["hits"], m["grounded"]) <= 100
                    )
                    self.assertTrue(0 <= m["ap"] <= 1)

    def test_portfolio_witnesses(self):
        import csv
        import gzip

        with (OUT / "gap_portfolio.csv").open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 400)
        used = {r[k] for r in rows for k in ("AB1", "AB2", "BC1", "BC2")}
        with gzip.open("pipeline/cache/pubmed_corpus.jsonl.gz", "rt") as f:
            docs = {r["pmid"]: r for r in map(json.loads, f) if r["pmid"] in used}
        for r in rows:
            self.assertEqual(len({r["AB1"], r["AB2"], r["BC1"], r["BC2"]}), 4)
            for arm in ["AB", "BC"]:
                for j in "12":
                    doc = docs[r[arm + j]]
                    self.assertLessEqual(doc["year"], int(r["cutoff"]))
                    self.assertTrue(
                        {r[arm[0]], r[arm[1]]} <= {m[0] for m in doc["mesh"]}
                    )
            expected = float(r["mean"]) + float(r["sd"]) * (1 - float(r["cosine"])) / 2
            self.assertAlmostEqual(
                float(r["score"]), expected * (1.25 if r["strict"] == "True" else 1)
            )

    def test_option_bias_control(self):
        cases = json.loads((OUT / "agent_cases.json").read_text())
        summary = json.loads((OUT / "order_summary.json").read_text())
        for m in ("smol", "qwen"):
            original = json.loads((OUT / f"agent_{m}.json").read_text())["rows"]
            swapped = json.loads((OUT / f"order_{m}.json").read_text())
            for graph in (True, False):
                hits = sum(
                    (a["margin"] >= b["swapped"]) == (cases[a["id"]]["answer"] == "A")
                    for a, b in zip(original, swapped, strict=True)
                    if a["graph"] == graph
                )
                self.assertEqual(summary[m]["graph" if graph else "text"], hits)
