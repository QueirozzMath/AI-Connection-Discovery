"""Separate candidate filtering from ranking, using the same historical cohorts."""
from pathlib import Path
import json
import numpy as np
from sklearn.metrics import average_precision_score
from evaluate_temporal import digest, load, snapshot, TEST_CUTOFFS


def compare(y, ra, specific):
    eligible = np.flatnonzero(specific > 0)
    if not y[eligible].any() or y[eligible].all():
        raise ValueError("Need both classes among eligible pairs")
    result = {"eligible": len(eligible), "positive": int(y[eligible].sum())}
    for name, score in [("ra", ra), ("specific", specific)]:
        result[name] = {"ap": float(average_precision_score(y[eligible], score[eligible]))}
        for k in (50, 100, 500):
            if k <= len(eligible):
                # Fractional expectation for a uniform draw within boundary ties.
                s = score[eligible]
                t = np.partition(s, -k)[-k]
                hits = y[eligible][s > t].sum() + (k - (s > t).sum()) * y[eligible][s == t].mean()
                result[name][f"p{k}"] = float(hits / k)
    return result


if __name__ == "__main__":
    corpus = Path("pipeline/cache/pubmed_corpus.jsonl.gz")
    vocab = Path("public/data/mesh-vocabulary.json.gz")
    data = load(corpus, vocab)
    out = dict(corpus=digest(corpus), vocabulary=digest(vocab), sample=80000, horizon=4, rows=[])
    for seed in (17, 31, 53):
        for year in TEST_CUTOFFS:
            pairs, y, ra, specific = snapshot(data, year, out["sample"], seed, structural_only=True)
            out["rows"].append(dict(seed=seed, cutoff=year, positives=int(y.sum()),
                                    **compare(y, ra, specific)))
            print(out["rows"][-1], flush=True)
    Path("research/results/bridge_audit.json").write_text(json.dumps(out, indent=2)+"\n")
