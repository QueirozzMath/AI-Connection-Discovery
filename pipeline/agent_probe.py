"""Paired, local two-role experiment on historical bibliographic bridge identification."""

import argparse
import gzip
import json
from collections import Counter
from pathlib import Path

import numpy as np
from evaluate_temporal import TEST_CUTOFFS, digest, load
from path_trial import CORPUS, OUT, VOCAB
from scipy.stats import binomtest


def tasks():
    years, matrix, valid, _ = load(CORPUS, VOCAB)
    with gzip.open(CORPUS, "rt") as f:
        docs = {r["pmid"]: r for r in map(json.loads, f)}
    names = {}
    for r in sorted(docs.values(), key=lambda r: r["year"]):
        for ui, name, _ in r["mesh"]:
            if ui.startswith("D"):
                names.setdefault(ui, name)
    ids = sorted(names)
    receipts = list(
        map(json.loads, (OUT / "path_receipts.jsonl").read_text().splitlines())
    )
    rng = np.random.default_rng(2027)
    cases = []
    for year in TEST_CUTOFFS:
        past = matrix[years <= year]
        nodes = np.flatnonzero(np.asarray(past.sum(axis=0)).ravel() >= 12)
        x = past[:, nodes]
        degree = np.diff((x.T @ x).indptr) - 1
        allowed = {
            ids[i] for i in nodes[valid[nodes] & (degree <= np.quantile(degree, 0.9))]
        }
        for r in receipts:
            if r["year"] != year:
                continue
            pmids, recovered = r["PS"]
            targets = sorted(allowed.intersection(recovered))
            if not targets:
                continue
            tags = [
                {u for u, _, _ in docs[p]["mesh"] if u.startswith("D")} - set(r["pair"])
                for p in pmids
            ]
            arms = [Counter(u for s in tags[j::2] for u in s) for j in (0, 1)]
            false = [
                u for u in set.union(*tags) & allowed if min(a[u] for a in arms) < 2
            ]
            if not false:
                continue
            foil = min(false, key=lambda u: (-sum(a[u] for a in arms), u))
            assert all(docs[p]["year"] <= year for p in pmids)
            assert min(a[targets[0]] for a in arms) >= 2
            cases.append(
                dict(
                    year=year, pair=r["pair"], pmids=pmids, target=targets[0], foil=foil
                )
            )
    positions = rng.permutation(np.arange(len(cases)) % 2)
    for i, (case, pos) in enumerate(zip(cases, positions)):
        choices = [case["target"], case["foil"]][:: 1 - 2 * int(pos)]
        case.update(id=i, answer="AB"[pos], choices=choices)
        lines = []
        for j, p in enumerate(case["pmids"]):
            doc = docs[p]
            terms = {u for u, *_ in doc["mesh"]}
            links = "".join(c for c, u in zip("AB", choices) if u in terms) or "-"
            lines.append((f"{'LR'[j % 2]}{j // 2 + 1} {doc['title'][:120]}", links))
        case.update(labels=[names[u] for u in choices], lines=lines)
    return cases


def prompt(case, graph):
    records = "\n".join(
        t + (f" [MeSH:{links}]" if graph else "") for t, links in case["lines"]
    )
    hint = (
        " Brackets list candidate links per paper (- means neither)." if graph else ""
    )
    return (
        "<|im_start|>system\nYou are a bibliographic analyst.<|im_end|>\n"
        "<|im_start|>user\nWhich topic links at least two L papers AND two R papers?"
        + hint
        + "\nA: "
        + case["labels"][0]
        + "\nB: "
        + case["labels"][1]
        + "\n"
        + records
        + "\nChoose A or B and briefly explain using paper IDs."
        "<|im_end|>\n<|im_start|>assistant\n"
    )


def run(llm, case, graph):
    def tokens(s):
        return llm.tokenize(s.encode(), add_bos=False, special=True)

    options = [tokens(letter) for letter in "AB"]
    assert all(len(t) == 1 for t in options)

    def logits():
        return np.ctypeslib.as_array(llm._ctx.get_logits(), shape=(llm.n_vocab(),))

    def choose():
        scores = logits()[[t[0] for t in options]]
        return "AB"[int(np.argmax(scores))], float(scores[0] - scores[1])

    llm.reset()
    start = tokens(prompt(case, graph))
    llm.eval(start)
    draft, margin = choose()
    assert np.isfinite(margin) and margin != 0
    llm.eval(tokens(draft + " because"))
    rationale = []
    for _ in range(24):
        token = int(np.argmax(logits()))
        if token in (llm.token_eos(), *tokens("<|im_end|>")):
            break
        rationale.append(token)
        llm.eval([token])
    critique = tokens(
        "<|im_end|>\n<|im_start|>user\nAs independent reviewer, check both sides. "
        "Correct the analyst if needed. Final answer A or B only."
        "<|im_end|>\n<|im_start|>assistant\n"
    )
    llm.eval(critique)
    final, final_margin = choose()
    return dict(
        id=case["id"],
        graph=graph,
        inputTokens=len(start) + len(critique),
        draft=draft,
        margin=margin,
        rationaleTokens=len(rationale),
        rationale=llm.detokenize(rationale).decode(errors="replace"),
        final=final,
        finalMargin=final_margin,
    )


def summarize(cases, rows):
    lookup = {(r["id"], r["graph"]): r for r in rows}
    assert len(lookup) == len(rows) == 2 * len(cases)
    out = {}
    for stage in ("draft", "final"):
        hits = np.array(
            [
                [lookup[c["id"], g][stage] == c["answer"] for g in (False, True)]
                for c in cases
            ],
            dtype=int,
        )
        d = hits[:, 1] - hits[:, 0]
        gains, losses = int(sum(d == 1)), int(sum(d == -1))
        out[stage] = dict(
            text=int(hits[:, 0].sum()),
            graph=int(hits[:, 1].sum()),
            gains=gains,
            losses=losses,
            p=binomtest(gains, gains + losses).pvalue if gains + losses else 1.0,
            choicesA=[
                sum(lookup[c["id"], g][stage] == "A" for c in cases)
                for g in (False, True)
            ],
        )
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("model", choices=["prepare", "smol", "qwen"])
    parser.add_argument("--dir", type=Path, default=Path("../models"))
    args = parser.parse_args()
    cases = tasks()
    print("Cases", len(cases), Counter(c["year"] for c in cases), flush=True)
    if args.model == "prepare":
        (OUT / "agent_cases.json").write_text(json.dumps(cases, indent=2) + "\n")
    else:
        from llama_cpp import Llama

        path = args.dir / (args.model + ".gguf")
        llm = Llama(
            model_path=str(path),
            n_ctx=1024,
            n_threads=4,
            n_threads_batch=4,
            verbose=False,
            seed=2027,
        )
        rows = []
        for c in cases:
            for graph in (False, True):
                rows.append(run(llm, c, graph))
            print(
                c["id"], rows[-2]["final"], rows[-1]["final"], c["answer"], flush=True
            )
        result = dict(
            model=args.model,
            sha256=digest(path),
            summary=summarize(cases, rows),
            rows=rows,
        )
        (OUT / ("agent_" + args.model + ".json")).write_text(
            json.dumps(result, indent=2) + "\n"
        )
        print(result["summary"])
