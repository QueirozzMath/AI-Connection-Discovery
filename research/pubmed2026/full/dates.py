import gzip,json,pathlib,concurrent.futures,subprocess,urllib.parse
v=json.load(gzip.open('mesh-vocabulary.json.gz'))['descriptors']
uids=sorted(d[0] for d in v)
def retrieve(batch):
 query = 'PREFIX mesh: <http://id.nlm.nih.gov/mesh/> SELECT ?x ?y WHERE { VALUES ?x { '+' '.join('mesh:'+k for k in batch)+' } ?x <http://id.nlm.nih.gov/mesh/vocab#dateIntroduced> ?y }'
 url = 'https://id.nlm.nih.gov/mesh/sparql?query='+urllib.parse.quote(query,safe='')+'&format=JSON'
 results = json.loads(subprocess.check_output(['curl','--retry','2','-fsSL',url]))['results']['bindings']
 return {r['x']['value'].split('/')[-1]: r['y']['value'] for r in results}
def one(i):
 p=pathlib.Path('dates/'+str(i))
 if not p.exists():
  try:p.write_text(json.dumps(retrieve(uids[i:i+75])))
  except Exception:print(i,flush=True);return {}
 return json.loads(p.read_text())
with concurrent.futures.ThreadPoolExecutor(3) as ex:
 dates={k:y for a in ex.map(one,range(0,len(uids),75)) for k,y in a.items()}
print(len(dates))
with open('vocab.tsv','w') as f:
 for u,n,b,*_ in v:print(int(u[1:]),dates.get(u,'9999')[:4],u,b[0][0] if b else '-',n,sep='\t',file=f)
