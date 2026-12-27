import subprocess as sp,hashlib,pathlib as pl,concurrent.futures as cf
P=pl.Path
todo=set(x.split()[0].zfill(4) for x in sp.check_output(['./scan'],text=True).splitlines())
def fix(i):
 d='baseline' if int(i)<=1334 else 'updatefiles'
 path=P('cache/fix'+i)
 url=f'https://ftp.ncbi.nlm.nih.gov/pubmed/{d}/pubmed26n{i}.xml.gz'
 sp.run(['curl','--retry','5','-fsSL',url,'-o',path],check=True)
 assert hashlib.file_digest(path.open('rb'),'md5').hexdigest()==P('data/'+i+'.md5').read_text()
 tmp=P('data/'+i+'.fix')
 with tmp.open('wb') as f:sp.run(['./corrected',path],stdout=f,check=True)
 tmp.replace('data/'+i);path.unlink()
 print(i,flush=True)
with cf.ThreadPoolExecutor(10) as ex:list(ex.map(fix,sorted(todo)))
