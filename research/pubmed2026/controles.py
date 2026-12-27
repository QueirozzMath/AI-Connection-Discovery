import csv,subprocess as s,json,concurrent.futures as cf,xml.etree.ElementTree as ET,time,threading,os
from collections import defaultdict
from pathlib import Path
cache=Path('/tmp/ctrl');cache.mkdir(exist_ok=True)
ids=[a['pmid'] for f in ['casos.tsv','casos_extra.tsv'] for a in csv.DictReader(open(f),delimiter='\t')]
lock=threading.Lock()
def fetch(key,pmids):
 p=cache/key
 if not p.exists():
  with lock: time.sleep(.42)
  xml=s.check_output(['curl','--retry','3','-fsSL','https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id='+','.join(pmids)+'&retmode=xml'])
  ET.fromstring(xml);p.write_bytes(xml)
 for a in ET.parse(p).findall('PubmedArticle/MedlineCitation'):
  yield a.findtext('PMID'),a.findtext('Article/Journal/JournalIssue/PubDate/Year'),a.findtext('Article/Journal/ISOAbbreviation'),a.findtext('Article/Journal/ISSN'),[d.get('UI') for d in a.findall('MeshHeadingList/MeshHeading/DescriptorName')]
groups=defaultdict(list)
for pmid,y,j,i,uis in fetch('cases.xml',ids):
 if y>='1995':groups[y,j,i].append((pmid,len(uis)))
def controls(key):
 y,j,i=key
 p=cache/(i+y+'.json')
 if not p.exists():
  q=f'SRC:MED AND ISSN:{i} AND PUB_YEAR:{y} AND HAS_ABSTRACT:Y AND PUB_TYPE:"Journal Article" NOT PUB_TYPE:Review'
  raw=s.check_output(['curl','--retry','3','-fsSLG','https://www.ebi.ac.uk/europepmc/webservices/rest/search','--data-urlencode','query='+q,'-d','format=json&pageSize=150'])
  json.loads(raw);p.write_bytes(raw)
 pmids=[a['pmid'] for a in json.loads(p.read_bytes())['resultList']['result'] if a.get('pmid') and a['pmid'] not in ids]
 pool=[(pmid,u) for pmid,year,journal,_,u in fetch(i+y+'.xml',pmids) if year==y and j==journal and u and pmid not in ids]
 rows=[]
 for case,n in groups[key]:
  for pid,u in sorted(pool,key=lambda x:(abs(len(x[1])-n),x[0]))[:20]:
   rows.append([case,pid,y,','.join(u),j])
 print(key,len(pool),len(rows),flush=True)
 return rows
with cf.ThreadPoolExecutor(5) as ex,open('controles.tsv','w') as f:
 w=csv.writer(f,delimiter='\t',lineterminator='\n');w.writerow(['caso','pmid','ano','uis','revista'])
 for rows in ex.map(controls,groups):w.writerows(rows);f.flush()
