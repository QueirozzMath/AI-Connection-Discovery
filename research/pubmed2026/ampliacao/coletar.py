import json,re,html,subprocess,csv,os
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
cache=Path('/tmp/lasker-referencias')
cache.mkdir(exist_ok=True)
def get(link,key):
 p=cache/key
 if not p.exists():
  raw=subprocess.check_output(['curl','--max-time','45','--retry','2','-fsSL',link])
  json.loads(raw);p.write_bytes(raw)
 return json.loads(p.read_bytes())
def page(n):
 return get(f'https://laskerfoundation.org/wp-json/wp/v2/winners?per_page=20&page={n}&_fields=title,link,content,year_of_award&orderby=date&order=desc',f'p{n}.json')
with ThreadPoolExecutor(3) as pool:
 pages=[x for z in pool.map(page,range(1,8)) for x in z]
def clean(x):
 return ' '.join(html.unescape(re.sub('<[^>]+>','',x)).split())
years={z['year_of_award'][0]:int(z['link'].split('/')[-2][:4]) for z in pages if re.search('/[0-9]{4}-winners/',z['link'])}
refs=[]
for z in pages:
 if z['year_of_award'][0] not in years or '-winners/' in z['link']:continue
 a=z['content']['rendered']
 for text in re.split(r'<h[1-6][^>]*>',a)[1:]:
  if not re.match(r'(?:selected|key) publications',clean(text)[:35],re.I):continue
  for par in re.findall(r'<p[^>]*>(.*?)</p>',text,re.S):
   txt=clean(par)
   match=re.search(r'\(((?:19|20)\d{2})\)\s*\.?\s*(.+)',txt)
   if not match:continue
   y,body=match.groups()
   if len(body)<30 or len(body)>550 or len(txt[:match.start()])>1200:continue
   refs.append((z['link'],years[z['year_of_award'][0]],y,txt[:match.start()].strip(),body))
print(len(refs),len(set(t[0] for t in refs)),flush=True)
with open('referencias.tsv','w') as f:
 w=csv.writer(f,delimiter='\t',lineterminator='\n');w.writerow(['fonte','ano_premio','ano_ref','autores','ref']);w.writerows(refs)
