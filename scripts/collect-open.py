import subprocess,json,sys,urllib.parse,time,concurrent.futures
from pathlib import Path
folder=Path(sys.argv[1])
out=folder/'open'
out.mkdir(exist_ok=True)
ids=sorted({pid for path in json.load(open(folder/'paths.json')) for arm in path['ids'] for pid in arm})
base='https://www.ebi.ac.uk/europepmc/webservices/rest/'
def get(url):
    return subprocess.check_output(['curl','-fsSL','--retry','1','--max-time','22',base+url])
def batch(i):
    group=ids[i:i+70]
    target=out/f'{i}.json'
    if not target.exists():
        query='SRC:MED AND (EXT_ID:'+ ' OR EXT_ID:'.join(group)+')'
        raw=get('search?'+urllib.parse.urlencode(dict(query=query,resultType='core',format='json',pageSize=70)))
        records=json.loads(raw)['resultList']['result']
        rows=[{k:r.get(k) for k in ['pmid','pmcid','abstractText','isOpenAccess','pubYear']} for r in records if r.get('pmid') in group]
        json.dump(rows,open(target,'w'))
    rows=json.load(open(target))
    print(i,len(rows),sum(r['isOpenAccess']=='Y' for r in rows),flush=True)
    for r in rows:
        if r['isOpenAccess']=='Y' and r['pmcid'] and r['pmcid'].startswith('PMC') and r['pmcid'][3:].isdigit():
            f=out/(r['pmcid']+'.xml')
            if not f.exists():
                try:f.write_bytes(get(r['pmcid']+'/fullTextXML'))
                except subprocess.CalledProcessError:pass
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    tasks=[]
    for i in range(0,len(ids),70):
        tasks.append(pool.submit(batch,i))
        time.sleep(.25)
    for t in tasks:
        try:t.result()
        except Exception as e:print(str(e)[:100])
