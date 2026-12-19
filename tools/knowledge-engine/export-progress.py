"""Build the small public progress snapshot from matching audit files, never raw corpus."""
import argparse
from datetime import date
import json
from pathlib import Path

def export(gate, smoke, capacity, as_of):
    cat = gate['catalog']
    if not (gate['gatePassed'] and gate['index']['exactPmidPopulationVerified']
            and cat['revision'] == smoke['catalog']['revision'] == capacity['revision']):
        raise ValueError('Reports must refer to the same audited revision')
    integrity = gate['integrity']
    return {
        "schemaVersion": 1, "asOf": date.fromisoformat(as_of).isoformat(),
        "sourceBranch": "research/pubmed-scale-5m", "edition": cat['edition'],
        "revision": cat['revision'], "records": cat['records'], "eligible": cat['evidenceArticles'],
        "firstYear": cat['start'], "lastYear": cat['end'],
        "baselineBatches": cat['baselineBatches'], "baselineExpected": cat['expectedBaselineBatches'],
        "nextBatch": None if cat['baselineComplete'] else cat['lastBatch']+1,
        "baselineComplete": cat['baselineComplete'], "meshAssociations": integrity['postings'],
        "pairEvents": integrity['pairEvents'], "diskBytes": gate['disk']['rootBytes'],
        "indexBytes": gate['disk']['indexBytes'],
        "indexBuildSeconds": gate['index']['manifest']['buildSessionSeconds'],
        "indexPeakRssMiB": gate['index']['manifest']['peakRssMiB'],
        "auditPassed": gate['gatePassed'], "exactIndexPopulation": gate['index']['exactPmidPopulationVerified'],
        "queries": smoke['searchSummary'], "graph": smoke['graph'],
        "discoverySeconds": [p['seconds'] for p in smoke['paths']],
        "capacity": {"targetRecords": capacity['targetRecords'], "estimatedFits": capacity['estimatedFits'],
                     "observedFreeBytes": capacity['observed']['freeBytes'],
                     "requiredFreeBytes": capacity['estimated']['requiredFreeBytes'],
                     "peakRootBytes": capacity['estimated']['peakRootBytes'],
                     "assumptions": capacity['assumptions']}
    }

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for key in ('gate', 'smoke', 'capacity', 'out'):
        p.add_argument('--'+key, type=Path, required=True)
    p.add_argument('--as-of', required=True)
    a = p.parse_args()
    args = [json.loads(x.read_text()) for x in (a.gate,a.smoke,a.capacity)]
    a.out.write_text(json.dumps(export(*args, a.as_of), indent=2, ensure_ascii=False)+'\n')
