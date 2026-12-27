from pathlib import Path
import hashlib,csv
with open('manifest.csv','w') as f:
 w=csv.writer(f);w.writerow(['file','md5_xml_gz','sha256_projection','bytes'])
 for i in range(1,1780):
  p=Path('data/%04d'%i)
  assert p.exists() and p.stat().st_size>0 and p.stat().st_size%4==0,p
  md5=p.with_suffix('.md5').read_text().strip()
  assert len(md5)==32
  w.writerow([f'pubmed26n{i:04}.xml.gz',md5,hashlib.file_digest(p.open('rb'),'sha256').hexdigest(),p.stat().st_size])
