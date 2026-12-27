from coletar import *
from urllib.parse import urlencode
import hashlib,unicodedata,difflib
def norm(x):
 x=unicodedata.normalize('NFKD',x.casefold()).encode('ascii','ignore').decode()
 return ' '.join(re.findall('[a-z0-9]+',x))
def query(ref):
 link,prize,y,auth,body=ref
 words=sorted(set(t for t in norm(body.split('. ')[0]).split() if len(t)>3 and t.isalpha()),key=lambda s:(-len(s),s))
 if len(words)<2:return ''
 return '(PUB_YEAR:'+y+' AND '+' AND '.join('TITLE:'+a for a in words[:4])+')'
queries=list(dict.fromkeys(query(r) for r in refs if query(r)))
def batch(qs):
 q='SRC:MED AND ('+' OR '.join(qs)+')'
 url='https://www.ebi.ac.uk/europepmc/webservices/rest/search?'+urlencode(dict(query=q,format='json',pageSize=500))
 d=get(url,hashlib.sha256(url.encode()).hexdigest()+'.json')
 if 'hitCount' not in d:raise ValueError(d)
 if d['hitCount']>500:
  if len(qs)==1:return []
  return batch(qs[:len(qs)//2])+batch(qs[len(qs)//2:])
 return d['resultList']['result']
with ThreadPoolExecutor(3) as pool:
 papers={a['pmid']:a for b in pool.map(batch,[queries[i:i+10] for i in range(0,len(queries),10)]) for a in b if a.get('pmid')}
print(len(papers))
from collections import defaultdict,Counter
import xml.etree.ElementTree as ET,time
byyear=defaultdict(list)
for p in papers.values():
 if p.get('authorString') and p.get('title'):byyear[p['pubYear']].append(p)
def similarity(title,body):
 a,b=norm(title).replace(' ',''),norm(body).replace(' ','')
 if len(a)<15:return 0
 return difflib.SequenceMatcher(None,a,b[:len(a)],autojunk=False).ratio()
def eligible(author1,author2):
 return bool(norm(author1).split() and norm(author2).split() and norm(author1).split()[0]==norm(author2).split()[0])
def match(r):
 link,prize,y,auth,body=r
 return [p['pmid'] for p in byyear[y] if eligible(auth,p['authorString']) and similarity(p['title'],body)>=.94]
matches=[match(r) for r in refs]
ids=sorted({m[0] for m in matches if len(m)==1})
print('candidates',len(ids),flush=True)
checked={}
for i in range(0,len(ids),100):
 chunk=ids[i:i+100]
 url='https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id='+','.join(chunk)
 path=cache/(hashlib.sha256(url.encode()).hexdigest()+'.xml')
 if not path.exists():
  time.sleep(.45)
  xml=subprocess.check_output(['curl','--retry','3','-fsSL',url])
  ET.fromstring(xml);path.write_bytes(xml)
 for a in ET.parse(path).findall('PubmedArticle/MedlineCitation'):
  checked[a.findtext('PMID')]=a
assert set(checked)==set(ids)
nobel={a['pmid'] for f in ['casos.tsv','casos_extra.tsv'] for a in csv.DictReader(open('../'+f),delimiter='\t')}
seen=set();audit=[];rows=[];mesh=[]
for i,(r,m) in enumerate(zip(refs,matches),1):
 link,prize,y,auth,body=r
 status='sem_match' if len(m)==0 else 'ambiguo'
 score=''
 if len(m)==1:
  pid=m[0];a=checked[pid];article=a.find('Article')
  title=''.join(article.find('ArticleTitle').itertext())
  first=article.findtext('AuthorList/Author/LastName','')
  year=article.findtext('Journal/JournalIssue/PubDate/Year')
  journal=article.findtext('Journal/ISOAbbreviation')
  score=similarity(title,body)
  hs=a.findall('MeshHeadingList/MeshHeading')
  if year!=y or not eligible(auth,first) or score<.94:status='falha_efetch'
  elif pid in nobel:status='sobreposicao_nobel'
  elif pid in seen:status='duplicado'
  elif not hs:status='sem_mesh'
  else:
   status='incluido';seen.add(pid)
   ds=[h.find('DescriptorName') for h in hs]
   rows.append([pid,year,title,link,prize,journal,first,','.join(d.get('UI') for d in ds),f'https://pubmed.ncbi.nlm.nih.gov/{pid}/'])
   for h,d in zip(hs,ds):
    mesh.append([pid,year,d.get('UI'),d.text,d.get('MajorTopicYN'),'Y' if h.find('QualifierName[@MajorTopicYN="Y"]') is not None else 'N','-'.join(z.text for z in a.findall('DateRevised/*'))])
 audit.append([i,status,','.join(m),score,link,y])
for fn,header,values in [('casos','pmid ano caso fonte ano_premio revista autor uis pubmed',rows),('auditoria','referencia status candidatos similaridade fonte ano',audit),('mesh','pmid ano ui descritor major_descritor major_qualificador data_revisao',mesh)]:
 with open(fn+'.tsv','w') as f:
  w=csv.writer(f,delimiter='\t',lineterminator='\n');w.writerow(header.split());w.writerows(values)
print(Counter(a[1] for a in audit))
print(len(rows),len(set(r[3] for r in rows)),len(mesh),sum(r[1]>='1995' for r in rows))
