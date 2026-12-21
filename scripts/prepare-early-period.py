"""Merge exact audited publication-decade rows for 1800–1939."""
import concurrent.futures, gzip, hashlib, json, pathlib, urllib.request
from collections import Counter
ROOT=pathlib.Path(__file__).resolve().parents[1]
manifest=json.loads((ROOT/'src/lib/decade-manifest.json').read_text())
revision=manifest['revision'];parts=[p for p in manifest['periods'] if p['end']<=1939]
counts=Counter(); weights=Counter(); expected=0; tasks=[]
for p in parts:
    key=f"{p['start']}-{p['end']}"
    data=(ROOT/f'public/data/decades/periods/{key}.json.gz').read_bytes()
    assert hashlib.sha256(data).hexdigest()==p['sha256']
    summary=json.loads(gzip.decompress(data)); assert summary['revision']==revision
    counts.update({rank:freq for rank,freq,_ in summary['nodes']})
    degree={rank:d for rank,_,d in summary['nodes']};expected+=2*p['edges']
    tasks.extend((key,bucket,degree) for bucket in summary['buckets'])
def get(task):
    key,bucket,degree=task
    url=f"https://raw.githubusercontent.com/QueirozzMath/AI-Connection-Discovery/{manifest['sourceCommit']}/rows/{key}/{bucket}.bin.gz"
    with urllib.request.urlopen(url,timeout=30) as r: data=gzip.decompress(r.read())
    hdr=f'MESH1:{revision}:{key}:'.encode(); assert data.startswith(hdr);pos=len(hdr)
    def read():
        nonlocal pos
        n=0
        for shift in range(0,35,7):
            v=data[pos];pos+=1;n+=(v&127)<<shift
            if v<128:return n
        raise ValueError('bad varint')
    start,end=read(),read()
    assert start==bucket*manifest['bucketSize'] and end==min(start+manifest['bucketSize'],manifest['descriptorCount'])
    out={}
    for rank in range(start,end):
        n=read();assert n==degree.get(rank,0)
        neigh=[];last=-1
        for _ in range(n):
            step=read();assert step>0;last+=step;assert last!=rank and last<manifest['descriptorCount'];neigh.append(last)
        for other in neigh:
            w=read();assert w>0;out[rank,other]=w
    assert pos==len(data)
    return out
actual=0
with concurrent.futures.ThreadPoolExecutor(max_workers=12) as e:
    for part in e.map(get,tasks):actual+=len(part);weights.update(part)
assert actual==expected
assert all(weights[b,a]==w for (a,b),w in weights.items())
edges=[[a,b,w] for (a,b),w in sorted(weights.items()) if a<b];deg=Counter(a for a,b in weights)
payload={'revision':revision,'start':1800,'end':1939,'records':sum(p['records'] for p in parts),'edgeCount':len(edges),'nodes':[[rank,count,deg[rank]] for rank,count in sorted(counts.items())],'edges':edges,'buckets':[]}
(ROOT/'public/data/decades/periods/1800-1939.json.gz').write_bytes(gzip.compress(json.dumps(payload,separators=(',',':')).encode(),mtime=0))
(ROOT/'src/lib/early-period.json').write_text(json.dumps(payload,separators=(',',':'))+'\n')
print({k:len(v) if isinstance(v,list) else v for k,v in payload.items()})
