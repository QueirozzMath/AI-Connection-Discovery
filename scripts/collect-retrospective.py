"""Run from repository root. Cache only locally. Requires Python 3 and curl."""
import json,gzip,time,subprocess,sys,itertools,xml.etree.ElementTree as ET
from pathlib import Path
folder=Path(sys.argv[1])
folder.mkdir(exist_ok=True)
data=json.load(gzip.open('public/data/corpus.json.gz'))
idx={c[1]:i for i,c in enumerate(data['concepts'])}
cases=[]
needed=set()
seen=set()
for y in ([2010,2015,2020,1990,1995,2000,2005] if "--expanded" in sys.argv else [2010,2015,2020]):
    paths=[]
    for p in json.load(open(f'public/data/discovery/{y}.json'))['items']:
        names=[p['a'],p['intermediaries'][0],p['c']]
        if all(n in idx for n in names):
            a,b,c=map(idx.get,names)
            paths.append((names,*[tuple(sorted(pair)) for pair in [(a,b),(b,c),(a,c)]]))
    edges={pair:[] for _,*pairs in paths for pair in pairs}
    for pmid,year,_,terms in data['articles']:
        if year<=y+5:
            for pair in itertools.combinations(sorted(set(terms)),2):
                if pair in edges: edges[pair].append((year,pmid))
    for names,l,r,ac in paths:
        if ac in seen or any(t<=y for t,_ in edges[ac]):continue
        arms=[[pid for t,pid in sorted(edges[k],reverse=True) if t<=y][:24] for k in (l,r)]
        if min(map(len,arms))<2:continue
        seen.add(ac)
        needed.update(sum(arms,[]))
        cases.append(dict(y=y,names=names,ids=arms,hit=bool(edges[ac]),later=edges[ac]))
    print(y,len(cases),len(needed),flush=True)
json.dump(cases,open(folder/'paths.json','w'))
ids=sorted(needed)
for i in range(0,len(ids),150):
    chunk=ids[i:i+150]
    file=folder/f'{i}.json'
    if file.exists():continue
    time.sleep(.4)
    url='https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id='+','.join(chunk)
    raw=subprocess.check_output(['curl','-fsSL','--max-time','35','--retry','2',url])
    rows=[]
    for a in ET.fromstring(raw).findall('PubmedArticle/MedlineCitation'):
        rows.append(dict(pmid=a.findtext('PMID'),abstract=' '.join(''.join(x.itertext()) for x in a.findall('Article/Abstract/AbstractText')),publication_types=[x.text for x in a.findall('Article/PublicationTypeList/PublicationType')],mesh=[dict(label=x.text) for x in a.findall('MeshHeadingList/MeshHeading/DescriptorName')]))
    assert all(r['pmid'] in chunk for r in rows) and rows
    json.dump(rows,open(file,'w'))
    print(i,len(rows),flush=True)
