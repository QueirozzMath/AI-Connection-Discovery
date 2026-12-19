"""Compare descriptor semantics, taxonomy and co-indexing in a rolling design."""

import argparse
import gzip
import json
from pathlib import Path

import numpy as np
import onnxruntime as rt
from evaluate_temporal import TEST_CUTOFFS, digest, load, snapshot
from path_trial import CORPUS, OUT, VOCAB
from scipy.stats import spearmanr
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from sklearn.preprocessing import StandardScaler, normalize
from tokenizers import Tokenizer


def embed(labels, directory):
    tok = Tokenizer.from_file(str(directory / "tokenizer.json"))
    tok.enable_padding()
    tok.enable_truncation(max_length=128)
    opts = rt.SessionOptions()
    opts.intra_op_num_threads = 2
    session = rt.InferenceSession(str(directory / "mini.onnx"), opts)
    vectors = []
    for i in range(0, len(labels), 64):
        batch = tok.encode_batch(labels[i : i + 64])
        inputs = {
            key: np.array([getattr(t, field) for t in batch], dtype=np.int64)
            for key, field in zip(
                ("input_ids", "attention_mask", "token_type_ids"),
                ("ids", "attention_mask", "type_ids"),
            )
        }
        hidden = session.run(None, inputs)[0]
        mask = inputs["attention_mask"][:, :, None]
        vectors.append((hidden * mask).sum(1) / mask.sum(1))
    return normalize(np.vstack(vectors))


def distance(paths1, paths2):
    if not paths1 or not paths2:
        return np.nan
    best = np.inf
    for a in paths1:
        for b in paths2:
            d = len(a) + len(b)
            for i, j in zip(a, b):
                if i != j:
                    break
                d -= 2
            best = min(d, best)
    return best


def fit(train, test, year):
    x, y = train
    norm = StandardScaler().fit(x)
    z, query = norm.transform(x), norm.transform(test)
    rng = np.random.default_rng(year + 2027)
    predictions = []
    for _ in range(32):
        w = rng.multinomial(len(y), np.full(len(y), 1 / len(y)))
        clf = LogisticRegression(max_iter=500).fit(z, y, sample_weight=w)
        predictions.append(clf.predict_proba(query)[:, 1])
    return np.mean(predictions, 0), np.std(predictions, 0)


def priority(mean, sd, cosine, support):
    gap = np.clip((1 - cosine) / 2, 0, 1)
    bonus = sd * gap
    return (mean + bonus) * (1 + 0.25 * (support > 0))


def intervals(scores, pairs, y, seed):
    # Vertex bootstrap: shared endpoints receive the same resampling weights.
    nodes, inverse = np.unique(pairs, return_inverse=True)
    left, right = inverse.reshape(pairs.shape).T
    rng = np.random.default_rng(seed)
    order = {}
    for name in ("priority", "ra", "lr", "hybrid", "grounding"):
        score = scores[name]
        idx = np.argsort(-score, kind="stable")
        end = np.r_[np.flatnonzero(np.diff(score[idx])), len(idx) - 1]
        order[name] = idx, end, y[idx]
    replicates = []
    for _ in range(500):
        counts = np.bincount(
            rng.integers(len(nodes), size=len(nodes)), minlength=len(nodes)
        )
        weight = counts[left] * counts[right]
        if not weight[y].sum():
            continue
        ap = {}
        for name, (idx, end, truth) in order.items():
            w = weight[idx]
            tp = np.cumsum(w * truth)[end]
            precision = tp / np.maximum(np.cumsum(w)[end], 1)
            ap[name] = float(np.sum(np.diff(tp, prepend=0) * precision) / tp[-1])
        replicates.append(ap)
    return {
        k: np.quantile(
            [r["priority"] - r[k] for r in replicates], [0.025, 0.975]
        ).tolist()
        for k in order
        if k != "priority"
    }


def metrics(score, y, strict, cos):
    top = np.argsort(-score, kind="stable")[:100]
    return dict(
        ap=float(average_precision_score(y, score)),
        hits=int(sum(y[top])),
        grounded=int(sum(strict[top])),
        groundedHits=int(sum(strict[top] & y[top])),
        gap=float(np.mean(1 - cos[top])),
    )


def main(directory):
    data = load(CORPUS, VOCAB)
    with gzip.open(CORPUS, "rt") as f:
        ids = sorted(
            {u for r in map(json.loads, f) for u, *_ in r["mesh"] if u.startswith("D")}
        )
    with gzip.open(VOCAB, "rt") as f:
        vocab = {
            u: (name, [(p[0], *p.split(".")) for p in trees])
            for u, name, trees, *_ in json.load(f)["descriptors"]
        }
    print("missing", len(set(ids) - set(vocab)), flush=True)
    names = [vocab.get(u, ("", ()))[0] for u in ids]
    trees = [vocab.get(u, ("", ()))[1] for u in ids]
    vec = embed(names, directory)
    results = dict(
        corpus=digest(CORPUS),
        vocab=digest(VOCAB),
        files={n: digest(directory / n) for n in ["mini.onnx", "tokenizer.json"]},
        rows=[],
    )
    for seed in (17, 31, 53):
        results["rows"] = run_seed(seed, data, names, trees, vec)
        results["seed"] = seed
        suffix = "" if seed == 17 else f"_{seed}"
        (OUT / ("gap_trial" + suffix + ".json")).write_text(
            json.dumps(results, indent=2) + "\n"
        )


def run_seed(seed, data, names, trees, vec):
    prior = None
    rows = []
    for year in (2002, *TEST_CUTOFFS):
        pairs, y, x, s = snapshot(data, year, 80000, seed, return_features=True)
        assert all(names[i] for i in np.unique(pairs))
        cos = np.concatenate(
            [
                np.einsum("ij,ij->i", vec[a], vec[c])
                for a, c in (p.T for p in np.array_split(pairs, 80))
            ]
        )
        hybrid = np.column_stack((x, cos))
        if prior is not None:
            dist = np.array([distance(trees[a], trees[c]) for a, c in pairs])
            valid = np.isfinite(dist)
            ra = x[:, 2]
            mu, sd = fit(prior, hybrid, year)
            base = LogisticRegression(max_iter=500)
            z = StandardScaler().fit(prior[0][:, :10])
            lr = base.fit(z.transform(prior[0][:, :10]), prior[1]).predict_proba(
                z.transform(x)
            )[:, 1]
            scores = dict(
                ltc=x[:, 0],
                ra=ra,
                semantic=cos,
                lr=lr,
                hybrid=mu,
                uncertainty=mu + sd,
                grounding=mu * (1 + 0.25 * (s > 0)),
                gapOnly=mu + sd * (1 - cos) / 2,
                priority=priority(mu, sd, cos, s),
            )
            # Post hoc sensitivity: how unexpected is a missing edge given exposure?
            exposure = np.expm1(x[:, 6]) * np.expm1(x[:, 7]) / np.sum(data[0] <= year)
            opportunity = -np.expm1(-exposure)
            scores["opportunity"] = (mu + sd * (1 - cos) / 2 * opportunity) * (
                1 + 0.25 * (s > 0)
            )
            scores["baggedGraph"], _ = fit((prior[0][:, :10], prior[1]), x, year)
            row = dict(
                year=year,
                bootstrap=intervals(scores, pairs, y, year + 2027)
                if seed == 17
                else None,
                treePairs=int(valid.sum()),
                rhoTree=float(spearmanr(1 - cos[valid], dist[valid]).statistic),
                rhoRA=float(spearmanr(cos, ra).statistic),
                shared=len(set(np.argsort(-cos)[:100]) & set(np.argsort(-ra)[:100])),
                methods={k: metrics(v, y, s > 0, cos) for k, v in scores.items()},
            )
            rows.append(row)
            print(
                year,
                row["rhoTree"],
                row["rhoRA"],
                row["methods"]["priority"],
                flush=True,
            )
        prior = hybrid, y
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", type=Path, default=Path("../models"))
    main(parser.parse_args().dir)
