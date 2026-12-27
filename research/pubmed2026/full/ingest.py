import concurrent.futures as cf,subprocess as sp,hashlib,pathlib as pl,re,time,os
P=pl.Path
files=[(d,i) for d in ['baseline','updatefiles'] for i in re.findall('href="pubmed26n(....).xml.gz"',P(d+'.html').read_text())]
assert [int(i) for _,i in files]==list(range(1,1780))
def curl(url,*args):
 return sp.check_output(['curl','-fsSL','--max-time','150','--retry','2',url,*args])
def work(k):
 d,i=k
 path=P('cache/'+i+'.gz');out=P('data/'+i)
 if out.exists():return
 url=f'https://ftp.ncbi.nlm.nih.gov/pubmed/{d}/pubmed26n{i}.xml.gz'
 try:
  while len(list(P('cache').glob('*.gz')))>90 and not path.exists():time.sleep(1)
  md=curl(url+'.md5').decode().split()[-1]
  if not path.exists() or hashlib.file_digest(path.open('rb'),'md5').hexdigest()!=md:
   curl(url,'-o',path)
  assert hashlib.file_digest(path.open('rb'),'md5').hexdigest()==md
  while not P('extract').exists():time.sleep(1)
  tmp=out.with_suffix('.tmp')
  with tmp.open('wb') as f:sp.run(['./extract',path],stdout=f,check=True)
  out.with_suffix('.md5').write_text(md)
  tmp.rename(out);path.unlink()
  print(i,flush=True)
 except Exception as e:print('FAIL',i,e,flush=True)
with cf.ThreadPoolExecutor(12) as ex:list(ex.map(work,files))
