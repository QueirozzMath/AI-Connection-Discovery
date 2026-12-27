"""Execute dentro de ampliacao/ após ../full/resolve. Não requer rede."""
from pathlib import Path
import csv, tempfile, subprocess, hashlib, statistics, os
os.chdir(Path(__file__).resolve().parent)
def read(name):
    with open(name+'.tsv',encoding='utf-8') as f:
        return list(csv.DictReader(f,delimiter='\t'))
def write(name,header,rows):
    with open(name+'.tsv','w',encoding='utf-8') as f:
        w=csv.writer(f,delimiter='\t',lineterminator='\n')
        w.writerow(header.split());w.writerows(rows)

cases={r['pmid']:r for r in read('casos') if int(r['ano'])>=1985}
exclude={r['pmid'] for f in ('../casos','../casos_extra') for r in read(f)}
exclude |= {p for a in read('auditoria') for p in a['candidatos'].split(',') if p}
pools={}
for row in read('candidatos'):
    pool=set(row['candidatos'].split(','))-exclude-{''}
    for pid in row['casos'].split(','):
        pools[pid]=pool
all_ids=set(cases).union(*pools.values())
with tempfile.TemporaryDirectory() as d:
    binpath=d+'/contar'
    subprocess.run(['g++','-std=c++17','-O3','contar.cpp','-o',binpath],check=True)
    records=subprocess.check_output([binpath],input='\n'.join(all_ids),text=True)
counts={}
for line in records.splitlines():
    pid,year,flag,n,indexed=line.split()
    assert pid not in counts
    counts[pid]=(year,int(flag),int(n),int(indexed))
pairs=[];audit=[];differences=[]
for pid,r in cases.items():
    group=r['fonte'].rstrip('/').split('/')[-1]
    year,flag,n,indexed=counts.get(pid,('',0,0,0))
    pool=pools.get(pid,set())
    valid=[p for p in pool if p in counts and counts[p][0]==year and counts[p][1]==0 and counts[p][2]>=2]
    selected=[]
    if year==r['ano'] and n>=2 and flag==0:
        def key(p):
            return abs(counts[p][2]-n),hashlib.sha256(f'{pid}/{p}'.encode()).digest()
        selected=sorted((p for p in valid if key(p)[0]<=2),key=key)[:10]
        pairs.extend((pid,p,group) for p in selected)
        differences.extend(abs(n-counts[p][2]) for p in selected)
    audit.append([pid,r['ano'],year,flag,n,indexed,len(pool),len(valid),len(selected),group])
write('controles','caso controle grupo',pairs)
write('auditoria_controles','caso ano_ref ano_local flags n_mesh ano_indexacao n_pool n_elegiveis n_pareados grupo',audit)
print('casos incluídos, pares, controles únicos, grupos, diferença absoluta média',
      len(set(p[0] for p in pairs)),len(pairs),len(set(p[1] for p in pairs)),len(set(p[2] for p in pairs)),
      statistics.mean(differences) if differences else None)
assert not set(p[1] for p in pairs)&exclude
assert len(pairs)==len(set(pairs))
