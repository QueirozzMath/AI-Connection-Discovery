"""Paired bibliographic retrieval trial. No generation or external services."""
import gzip
import json
from pathlib import Path
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize
from sklearn.metrics import average_precision_score
from evaluate_temporal import load, snapshot, digest, TEST_CUTOFFS

CORPUS = Path("pipeline/cache/pubmed_corpus.jsonl.gz")
VOCAB = Path("public/data/mesh-vocabulary.json.gz")
OUT = Path("research/results")


def retrieve(arms, base, tags, adaptive, feedback=None):
    if feedback is None:
        feedback = tags
    selected = [[], []]
    history = []
    for step in range(6):
        side = step % 2
        opposite = set().union(*(feedback[i] for i in selected[1-side]))
        def utility(i):
            return (base[side][i] + int(adaptive and bool(feedback[i] & opposite)), -i)
        chosen = max((i for i in arms[side] if i not in selected[side]), key=utility)
        selected[side].append(chosen)
        history.append(chosen)
    witnesses = set().union(*(tags[i] for i in history))
    return history, sorted(b for b in witnesses if all(
        sum(b in tags[i] for i in group) >= 2 for group in selected))


def main():
    data = load(CORPUS, VOCAB)
    years, incidence, _, _ = data
    with gzip.open(CORPUS, "rt") as f:
        records = [json.loads(line) for line in f]
    names = sorted({ui for r in records for ui, *_ in r['mesh'] if ui.startswith('D')})
    trials, summary = [], []
    for year in TEST_CUTOFFS:
        ids = np.flatnonzero(years <= year)
        past = incidence[ids]
        nodes = np.flatnonzero(np.asarray(past.sum(axis=0)).ravel() >= 12)
        x = past[:, nodes].tocsc()
        titles = TfidfVectorizer(stop_words="english").fit_transform(
            records[i]["title"] or "" for i in ids)
        profiles = normalize(x.T @ titles)
        pairs, y, ra, specific = snapshot(data, year, 80000, 17, structural_only=True)
        text = np.concatenate([np.asarray(profiles[a].multiply(profiles[c]).sum(axis=1)).ravel()
                               for a, c in (chunk.T for chunk in np.array_split(pairs, 200))])
        row = dict(year=year, positives=int(y.sum()), articles=len(ids))
        top = {}
        for name, score in [('text', text), ('graph', ra)]:
            top[name] = set(np.argsort(-score, kind="stable")[:100].tolist())
            row[name] = dict(ap=float(average_precision_score(y, score)),
                             hits=int(y[list(top[name])].sum()))
        common = top['text'] & top['graph']
        row.update(shared=len(common), sharedHits=sum(int(y[i]) for i in common))
        counts = {k: 0 for k in ('TS','TA','TM','GS','GA','PS')}
        adjacency = x.T @ x
        degrees = np.diff(adjacency.indptr)-1
        allowed = set(nodes[(degrees <= np.quantile(degrees,.9)) & data[2][nodes]])
        feasible = 0
        strict = dict.fromkeys(counts, 0)
        for a, c in pairs[:250]:
            arms = [x.indices[x.indptr[j]:x.indptr[j+1]] for j in (a,c)]
            tags = {i: set(past[i].indices) - {nodes[a], nodes[c]} for i in np.concatenate(arms)}
            shared = set.intersection(*(set().union(*(tags[i] for i in arm)) for arm in arms))
            # Graph policy prioritizes bridges with repeated support in both arms.
            from collections import Counter
            freq = [Counter(b for i in arm for b in tags[i]) for arm in arms]
            bridges = {b for b in shared if min(f[b] for f in freq) >= 2}
            entry = dict(year=year, pair=[names[nodes[j]] for j in (a,c)])
            lexical = [dict(zip(arm, (titles[arm] @ profiles[j].T).toarray().ravel()))
                       for arm,j in zip(arms,(c,a))]
            graph = [{i: float(bool(tags[i] & bridges)) for i in arm} for arm in arms]
            targets = bridges & allowed
            feasible += bool(targets)
            target = min(targets) if targets else None
            focused = [{i: int(target in tags[i]) for i in arm} for arm in arms]
            words = {i: set(titles.indices[titles.indptr[i]:titles.indptr[i+1]]) for i in tags}
            for key in counts:
                history, found = retrieve(arms, focused if key=="PS" else graph if key[0]=='G' else lexical,
                                          tags, key[1]!='S', words if key=='TA' else tags)
                strict[key] += bool(allowed.intersection(found))
                counts[key] += bool(found)
                entry[key] = [[records[ids[i]]['pmid'] for i in history], [names[b] for b in found]]
            trials.append(entry)
        assert strict['PS'] == feasible
        row['feasible'] = feasible
        row['strict'] = strict
        row['counts'] = counts
        summary.append(row)
        print(row, flush=True)
    (OUT/'path_trial.json').write_text(json.dumps(dict(corpus=digest(CORPUS),
        vocabulary=digest(VOCAB), results=summary), indent=2)+'\n')
    (OUT/'path_receipts.jsonl').write_text(''.join(json.dumps(r)+'\n' for r in trials))


if __name__ == '__main__':
    main()
