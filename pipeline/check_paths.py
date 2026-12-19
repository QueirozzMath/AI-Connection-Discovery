"""Reconstruct all retrieved intermediaries from PMIDs alone."""
import gzip
import json
from collections import Counter
from pathlib import Path
import numpy as np


def check():
    with gzip.open('pipeline/cache/pubmed_corpus.jsonl.gz','rt') as f:
        records = {r['pmid']: (r['year'], {u for u,*_ in r['mesh'] if u.startswith('D')})
                   for r in map(json.loads,f)}
    out = Path('research/results')
    rows = [json.loads(line) for line in (out/'path_receipts.jsonl').read_text().splitlines()]
    totals = json.loads((out/'path_trial.json').read_text())['results']
    assert len(rows) == len({(r['year'],*r['pair']) for r in rows}) == 1000
    for stats in totals:
        cohort = [r for r in rows if r['year']==stats['year']]
        assert len(cohort)==250
        for mode, count in stats['counts'].items():
            assert sum(bool(r[mode][1]) for r in cohort)==count
            for r in cohort:
                pmids, reported = r[mode]
                assert len(set(pmids))==len(pmids)==6
                arms = [Counter(),Counter()]
                for j,p in enumerate(pmids):
                    year,tags = records[p]
                    assert year<=r['year'] and tags.intersection(r['pair'])=={r['pair'][j%2]}
                    arms[j%2].update(tags)
                assert sorted(u for u,n in (arms[0]&arms[1]).items() if n>=2)==reported
    for mode in totals[0]['counts']:
        print(mode, sum(bool(set(r[mode][1])-{'D006801'}) for r in rows))
    rng = np.random.default_rng(2027)
    diffs = np.array([int(bool(r['GA'][1]))-int(bool(r['TA'][1])) for r in rows]).reshape(4,250)
    draws = np.stack([rng.choice(block,(5000,250)).mean(1) for block in diffs])
    print(Counter(diffs.flat),np.quantile(draws.mean(0),[.025,.975]))


if __name__=='__main__':
    check()
