from resolver import *
from collections import defaultdict
groups=defaultdict(list)
for r in rows:
 if int(r[1])>=1985:
  j=checked[r[0]].findtext('Article/Journal/ISSN')
  if j:groups[(j,r[1])].append(r[0])
print(len(groups),sum(map(len,groups.values())),flush=True)
def lookup(k):
 j,y=k
 q=f'SRC:MED AND ISSN:{j} AND PUB_YEAR:{y} AND HAS_ABSTRACT:Y AND PUB_TYPE:"Journal Article" NOT PUB_TYPE:Review'
 url='https://www.ebi.ac.uk/europepmc/webservices/rest/search?'+urlencode(dict(query=q,resultType='idlist',format='json',pageSize=300))
 key=hashlib.sha256(url.encode()).hexdigest()+'.json'
 for trial in range(3):
  try:
   raw=get(url,key)
   result=raw['resultList']['result']
   return [a['pmid'] for a in result if a.get('pmid') and a['pmid'] not in set(ids)|nobel]
  except Exception:
   (cache/key).unlink(missing_ok=True)
   time.sleep(1+trial)
 print('error',k,flush=True)
 return []
with ThreadPoolExecutor(4) as pool,open('candidatos.tsv','w') as fp:
 w=csv.writer(fp,delimiter='\t',lineterminator='\n')
 w.writerow(['issn','ano','casos','candidatos'])
 for k,values in zip(groups,pool.map(lookup,groups)):
  w.writerow([*k,','.join(groups[k]),','.join(values)]);fp.flush()
