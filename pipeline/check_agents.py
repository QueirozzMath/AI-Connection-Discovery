"""Replay scoring independently of the LLM. Checks links, never clinical truth."""

import gzip
import json
import re
from collections import Counter

from agent_probe import summarize
from path_trial import CORPUS, OUT
from sklearn.metrics import roc_auc_score


def grounding(case, row):
    refs = set(re.findall(r"\b[LR]\d+\b", row["rationale"].upper()))
    evidence = {title[:2] for title, tags in case["lines"] if row["draft"] in tags}
    correct = refs & evidence
    return dict(
        anyID=bool(refs),
        unsupported=bool(refs - evidence),
        both=not (refs - evidence) and {s[0] for s in correct} == {"L", "R"},
        complete=not (refs - evidence)
        and all(sum(s[0] == side for s in correct) >= 2 for side in "LR"),
    )


def main():
    cases = json.loads((OUT / "agent_cases.json").read_text())
    with gzip.open(CORPUS, "rt") as f:
        docs = {r["pmid"]: r for r in map(json.loads, f)}
    assert Counter(c["answer"] for c in cases) == {"A": 24, "B": 24}
    for c in cases:
        assert len(set(c["pmids"])) == len(c["lines"]) == 6
        for i, (p, (title, links)) in enumerate(zip(c["pmids"], c["lines"])):
            assert docs[p]["year"] <= c["year"]
            assert title == f"{'LR'[i % 2]}{i // 2 + 1} {docs[p]['title'][:120]}"
            terms = {ui for ui, *_ in docs[p]["mesh"]}
            assert (
                "".join(k for k, u in zip("AB", c["choices"]) if u in terms) or "-"
            ) == links
        for letter in "AB":
            ok = all(
                sum(letter in tags for _, tags in c["lines"][j::2]) >= 2 for j in (0, 1)
            )
            assert ok == (letter == c["answer"])
    scores = {}
    for model in ("smol", "qwen"):
        result = json.loads((OUT / f"agent_{model}.json").read_text())
        assert result["summary"] == summarize(cases, result["rows"])
        scores[model] = result["summary"]
        for graph in [False, True]:
            rows = [r for r in result["rows"] if r["graph"] == graph]
            counts = Counter()
            for row in rows:
                counts.update(grounding(cases[row["id"]], row))
            # Post hoc position-bias diagnostic; no change to the decoded answers.
            for key in ("margin", "finalMargin"):
                counts[key + "AUC"] = float(
                    roc_auc_score(
                        [cases[r["id"]]["answer"] == "A" for r in rows],
                        [r[key] for r in rows],
                    )
                )
            scores[model]["graph" if graph else "text"] = dict(
                counts,
                inputTokens=sum(r["inputTokens"] for r in rows),
                generatedRationaleTokens=sum(r["rationaleTokens"] for r in rows),
            )
    print(json.dumps(scores, indent=2))
    (OUT / "agent_summary.json").write_text(json.dumps(scores, indent=2) + "\n")


if __name__ == "__main__":
    main()
