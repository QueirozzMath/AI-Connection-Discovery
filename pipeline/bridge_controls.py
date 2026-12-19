"""Non-generative controls on the identical six-paper bridge task."""

import argparse
import json
from pathlib import Path

import numpy as np
from gap_trial import embed
from path_trial import OUT
from sklearn.feature_extraction.text import TfidfVectorizer


def select(similarities):
    # The second-highest support on each side must be strong.
    support = [np.sort(similarities[i::2], axis=0)[-2] for i in (0, 1)]
    return "AB"[int(np.argmax(np.minimum(*support)))]


def main(directory):
    cases = json.loads((OUT / "agent_cases.json").read_text())
    labels = [
        t
        for case in cases
        for t in [*case["labels"], *[r[0][3:] for r in case["lines"]]]
    ]
    dense = embed(labels, directory)
    answers = []
    for i, case in enumerate(cases):
        vec = dense[i * 8 : i * 8 + 8]
        lex = TfidfVectorizer(stop_words="english").fit_transform(
            labels[i * 8 : i * 8 + 8]
        )
        links = np.array(
            [[k in tags for k in "AB"] for _, tags in case["lines"]], dtype=float
        )
        answers.append(
            dict(
                id=i,
                count=select(links),
                mini=select(vec[2:] @ vec[:2].T),
                lexical=select((lex[2:] @ lex[:2].T).toarray()),
            )
        )
    hits = {
        k: sum(r[k] == c["answer"] for r, c in zip(answers, cases))
        for k in ("count", "mini", "lexical")
    }
    assert hits["count"] == len(cases)
    print(hits)
    (OUT / "bridge_controls.json").write_text(
        json.dumps(dict(hits=hits, answers=answers), indent=2) + "\n"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", type=Path, default=Path("../models"))
    main(parser.parse_args().dir)
