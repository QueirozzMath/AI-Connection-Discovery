"""Post hoc check for option bias. One extra analyst forward pass; no new reviews."""

import argparse
import json
from pathlib import Path

import numpy as np
from agent_probe import prompt
from llama_cpp import Llama
from path_trial import OUT
from scipy.stats import binomtest


def swap(case):
    reverse = {"A": "B", "B": "A", "AB": "AB", "-": "-"}
    return dict(
        case,
        labels=case["labels"][::-1],
        choices=case["choices"][::-1],
        answer=reverse[case["answer"]],
        lines=[[title, reverse[tags]] for title, tags in case["lines"]],
    )


def measure(cases, model, directory):
    llm = Llama(
        model_path=str(directory / (model + ".gguf")),
        n_ctx=1024,
        n_threads=2,
        n_threads_batch=2,
        verbose=False,
        seed=2027,
    )
    options = [
        llm.tokenize(letter, add_bos=False, special=True) for letter in (b"A", b"B")
    ]
    assert all(len(o) == 1 for o in options)
    rows = []
    for c in cases:
        flipped = swap(c)
        assert swap(flipped) == c
        for graph in (False, True):
            llm.reset()
            llm.eval(
                llm.tokenize(
                    prompt(flipped, graph).encode(), add_bos=False, special=True
                )
            )
            scores = np.ctypeslib.as_array(
                llm._ctx.get_logits(), shape=(llm.n_vocab(),)
            )
            margin = float(scores[options[0][0]] - scores[options[1][0]])
            rows.append(dict(id=c["id"], graph=graph, swapped=margin))
        print(model, c["id"], flush=True)
    (OUT / f"order_{model}.json").write_text(json.dumps(rows, indent=2) + "\n")


def score(cases, model):
    original = json.loads((OUT / f"agent_{model}.json").read_text())["rows"]
    reverse = json.loads((OUT / f"order_{model}.json").read_text())
    hits = {}
    for r, s in zip(original, reverse, strict=True):
        key = r["id"], r["graph"]
        assert key == (s["id"], s["graph"])
        margin = (r["margin"] - s["swapped"]) / 2
        hits[key] = ("A" if margin >= 0 else "B") == cases[key[0]]["answer"]
    h = np.array([[hits[c["id"], g] for g in (False, True)] for c in cases], int)
    d = h[:, 1] - h[:, 0]
    gains, losses = int(sum(d == 1)), int(sum(d == -1))
    return dict(
        text=int(h[:, 0].sum()),
        graph=int(h[:, 1].sum()),
        gains=gains,
        losses=losses,
        p=binomtest(gains, gains + losses).pvalue if gains + losses else 1.0,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", type=Path, default=Path("../models"))
    parser.add_argument("--score-only", action="store_true")
    args = parser.parse_args()
    cases = json.loads((OUT / "agent_cases.json").read_text())
    if not args.score_only:
        for name in ("smol", "qwen"):
            measure(cases, name, args.dir)
    values = {name: score(cases, name) for name in ("smol", "qwen")}
    print(values)
    (OUT / "order_summary.json").write_text(json.dumps(values, indent=2) + "\n")
