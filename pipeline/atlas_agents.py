"""Order-balanced decisions on conflicts between two frozen atlas retrieval tools."""

import gzip
import json
import sys
import time
from pathlib import Path

import numpy as np
from llama_cpp import Llama

OUT = Path("research/results/atlas")
VOCAB = json.load(gzip.open("../decade-release/dictionary.json.gz"))["descriptors"]
ARMS = ("names", "embedding", "graph", "both")


def cases(year):
    # No outcome filter. Slots are balanced across source periods.
    with gzip.open(OUT / f"{year}.jsonl.gz") as f:
        n = 0
        for r in map(json.loads, f):
            u, v = r["picks"]["graph"][0], r["picks"]["emb"][0]
            if u == v or r["detail"][str(u)][3] == 0:
                continue
            yield dict(year=year, a=r["a"], g=u, e=v)
            n += 1
            if n == 8:
                return
    raise ValueError("insufficient disagreements")


def context(task, reverse):
    pair = [task["g"], task["e"]][:: (-1 if reverse else 1)]
    a, l, r = [VOCAB[t][1] for t in (task["a"], *pair)]
    return (
        f"<|im_start|>system\nYou forecast PubMed indexing.<|im_end|>\n<|im_start|>user\n"
        f"Which topic is more likely to appear with {a} in the {task['year'] + 10}s?\n"
        f"A: {l}\nB: {r}\nTool votes (X unavailable). Choose A or B.\n"
    )


def vote(arm, reverse):
    g = "BA" if reverse else "AB"
    graph = g[0] if arm in ("graph", "both") else "X"
    embedding = g[1] if arm in ("embedding", "both") else "X"
    return f"Graph: {graph}\nEmbedding: {embedding}<|im_end|>\n<|im_start|>assistant\n"


def critic(answer):
    return (
        answer
        + "<|im_end|>\n<|im_start|>user\nReview that choice. Final A or B?<|im_end|>\n<|im_start|>assistant\n"
    )


def run(model, resume=False):
    path = Path("../models") / (model + ".gguf")
    llm = Llama(
        model_path=str(path),
        n_ctx=256,
        n_threads=1,
        n_threads_batch=1,
        verbose=False,
        seed=2027,
    )

    def tokens(s):
        return llm.tokenize(s.encode(), add_bos=False, special=True)

    letters = [tokens(t) for t in "AB"]
    assert all(len(t) == 1 for t in letters)

    def decide():
        values = np.ctypeslib.as_array(llm._ctx.get_logits(), shape=(llm.n_vocab(),))
        a, b = values[[t[0] for t in letters]]
        assert np.isfinite(a - b) and a != b
        return ("A" if a > b else "B"), float(a - b)

    start = time.monotonic()
    results = OUT / f"{model}.jsonl"
    lines = results.read_text().splitlines() if resume and results.exists() else []
    done = len(lines) // 8
    if done:
        expected = [t for year in range(1960, 2010, 10) for t in cases(year)]
        assert done <= len(expected)
        for i, s in enumerate(lines[: done * 8]):
            row = json.loads(s)
            assert all(row[k] == v for k, v in expected[i // 8].items())
            assert row["arm"] == ARMS[i % 4] and row["reverse"] == bool(i % 8 >= 4)
    results.write_text("".join(s + "\n" for s in lines[: done * 8]))
    with results.open("a") as out:
        for year in range(1960, 2010, 10):
            for j, task in enumerate(cases(year)):
                if done:
                    done -= 1
                    continue
                for rev in (False, True):
                    pre = tokens(context(task, rev))
                    llm.reset()
                    llm.eval(pre)
                    lengths = []
                    for arm in ARMS:
                        llm.n_tokens = len(
                            pre
                        )  # llama_cpp.eval removes later KV entries
                        suff = tokens(vote(arm, rev))
                        llm.eval(suff)
                        draft, d = decide()
                        reply = tokens(critic(draft))
                        llm.eval(reply)
                        final, m = decide()
                        lengths.append(len(pre) + len(suff) + len(reply))
                        assert lengths[-1] + 1 <= 192
                        row = dict(
                            **task,
                            reverse=rev,
                            arm=arm,
                            draft=draft,
                            margin=d,
                            final=final,
                            finalMargin=m,
                            tokens=lengths[-1] + 1,
                        )
                        print(json.dumps(row), file=out, flush=True)
                    assert len(set(lengths)) == 1
                print(model, year, j, round(time.monotonic() - start, 1), flush=True)


if __name__ == "__main__":
    assert sys.argv[1] in ("smol", "qwen")
    run(sys.argv[1], "--resume" in sys.argv)
