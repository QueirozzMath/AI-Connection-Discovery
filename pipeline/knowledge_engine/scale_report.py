"""Summarize measured scale sessions from JSONL logs; never infer imported count from filenames."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import statistics


def read_log(path):
    result=[]
    for line in path.read_text().splitlines():
        try:r=json.loads(line)
        except json.JSONDecodeError:continue
        if isinstance(r,dict) and r.get('stage')=='baseline-growth':result.append(r)
    return result


def summarize(paths):
    sessions=[]
    for path in paths:
        rows=read_log(path)
        if not rows:continue
        start=rows[0];last=rows[-1]
        batches=[r for r in rows if r.get('reason')=='batch-committed']
        stages={}
        for key in ('downloadSeconds','convertSeconds','applySeconds'):
            values=[r[key] for r in batches if key in r]
            if values:stages[key]={'median':round(statistics.median(values),3),'max':max(values)}
        worker=[r['stageWorkerPeakRssMiB'] for r in batches if r.get('stageWorkerPeakRssMiB') is not None]
        added=last['records']-start['records'];elapsed=last['elapsedSeconds']
        samples=[]
        for r in batches:
            if r['batch']%10==0 or r is batches[-1]:
                samples.append({k:r[k] for k in ('records','evidenceArticles','completedBatches','disk','elapsedSeconds','peakRssMiB')})
        sessions.append({'firstCommittedBatch':start['completedBatches'],'lastCommittedBatch':last['completedBatches'],
            'initialRecords':start['records'],'finalRecords':last['records'],'recordsAdded':added,'eligibleFinal':last['evidenceArticles'],
            'elapsedSeconds':elapsed,'recordsPerSecond':round(added/elapsed,1) if elapsed else None,
            'lastReason':last['reason'],'goalReached':last['goalReached'],'stageWorkers':max((r.get('stageWorkers',0) for r in batches),default=0),
            'peakWriterRssMiB':max(r['peakRssMiB'] for r in rows),'maxWorkerPeakRssMiB':max(worker) if worker else None,
            'stageTimings':stages,'lastDisk':last['disk'],'revision':last['revision'],'samples':samples})
    if not sessions:raise ValueError('No scale-controller session logs')
    return {'sessions':sessions,'note':'Measured writer and per-worker RSS maxima are not total simultaneous memory; times exclude the initial legacy ingestion and index build. Linux executor, not MacBook or Docker.'}


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('logs',type=Path,nargs='+');p.add_argument('--out',type=Path,required=True)
    a=p.parse_args();a.out.write_text(json.dumps(summarize(a.logs),indent=2)+'\n')
