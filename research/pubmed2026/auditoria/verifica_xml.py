"""Reference implementation for full/extract.cpp and full/resolve.cpp, CPython 3.12 Linux."""
from collections import Counter
import argparse, gzip, hashlib, json, re, shutil, struct, subprocess, tempfile
from pathlib import Path
from xml.etree import ElementTree as ET

def digest(path, algo='sha256'):
    with path.open('rb') as f:
        return hashlib.file_digest(f, algo).hexdigest()

def parse(path):
    with gzip.open(path,'rb') as src:
        reader=ET.iterparse(src,events=('start','end'))
        _,root=next(reader)
        assert root.tag=='PubmedArticleSet'
        for ev,item in reader:
            if ev!='end':continue
            if item.tag=='PubmedArticle':
                c=item.find('MedlineCitation')
                pub=c.find('Article/Journal/JournalIssue/PubDate')
                raw=(pub.findtext('Year') or pub.findtext('MedlineDate') or '') if pub is not None else ''
                match=re.search(r'(?<!\d)\d{4}(?!\d)',raw)
                year=int(match[0]) if match else 0
                pmid=int(c.findtext('PMID'))
                med=int(item.findtext("PubmedData/History/PubMedPubDate[@PubStatus='medline']/Year") or 0)
                completed=int(c.findtext('DateCompleted/Year') or 0)
                types={e.text for e in c.findall('Article/PublicationTypeList/PublicationType')}
                flags=int('Review' in types)+2*int('Retracted Publication' in types)
                terms=tuple(int(d.attrib['UI'][1:]) for d in c.findall('MeshHeadingList/MeshHeading/DescriptorName'))
                yield pmid,year,med,completed,flags,terms
            elif item.tag=='PubmedBookArticle':
                yield int(item.findtext('BookDocument/PMID')),0,0,0,4,()
            elif item.tag=='DeleteCitation':
                for e in item.findall('PMID'):yield int(e.text),0,0,0,8,()
            else:continue
            root.clear()

def rows(path, raw):
    buf=path.read_bytes()
    code='i' if raw else 'H'
    head=struct.Struct('=6i' if raw else '=5H')
    pos=0
    while pos<len(buf):
        fields=head.unpack_from(buf,pos)
        pos+=head.size
        terms=struct.Struct('='+str(fields[-1])+code)
        tail=terms.unpack_from(buf,pos)
        pos+=terms.size
        if raw:yield (*fields[:-1],tail)
        else:yield (fields[0]+65536*fields[1],int(path.name),fields[2],fields[3],tail)
    assert pos==len(buf)

def download(folder,i,reuse):
    loc='baseline' if i<=1334 else 'updatefiles'
    url=f'https://ftp.ncbi.nlm.nih.gov/pubmed/{loc}/pubmed26n{i:04}.xml.gz'
    path=folder/f'{i:04}.gz'
    md=path.with_suffix('.md5')
    for f,suffix in ((md,'.md5'),(path,'')):
        if not (reuse and f.exists()):
            subprocess.run(['curl','-fsSL','--retry','3','-o',str(f),url+suffix],check=True)
    assert digest(path,'md5')==md.read_text().split()[-1]
    return path

def expected(active,vocab):
    for pmid,(p,y,m,c,flags,terms) in active.items():
        t=max(y,m,c)
        if flags&6 or y<1600 or not 1900<=t<=2026 or max(m,c)<1900:continue
        z=tuple(sorted({vocab[u][0] for u in terms if u in vocab and vocab[u][1]<=t}))
        if z:yield pmid,t,y,flags,z

def compare(full,tmp,files,reuse):
    for d in ('data','years','cache'):(tmp/d).mkdir()
    shutil.copyfile(full/'vocab.tsv',tmp/'vocab.tsv')
    info={'sha256':{f:digest(full/f) for f in ['extract.cpp','resolve.cpp','vocab.tsv']},'batches':{}}
    for prog in ('extract','resolve'):
        subprocess.run(['g++','-O2','-std=c++17',str(full/(prog+'.cpp')),'-o',str(tmp/prog),*(['-l:libdeflate.so.0'] if prog=='extract' else [])],check=True)
    vocab={}
    for ix,line in enumerate((tmp/'vocab.tsv').read_text().splitlines(),1):
        u,y,*_=line.split('\t')
        assert int(u) not in vocab
        vocab[int(u)]=(ix,int(y))
    active={}; update=0; delete_hits=0
    for k,i in enumerate(files,1):
        path=download(reuse or tmp,i,reuse)
        out=tmp/'data'/f'{k:04}'
        with out.open('wb') as f:subprocess.run(['./extract',str(path)],cwd=tmp,stdout=f,check=True)
        xml=list(parse(path))
        binary=list(rows(out,True))
        diff=Counter(xml)-Counter(binary)
        extra=Counter(binary)-Counter(xml)
        archived=full/'data'/f'{i:04}'
        for row in xml:
            p=row[0]
            if row[4]==8:
                delete_hits+=int(p in active)
                active.pop(p,None)
            else:
                update+=int(p in active)
                active[p]=row
        rec={'md5':digest(path,'md5'),'binary_sha256':digest(out),'archived_matches':digest(out)==digest(archived) if archived.exists() else None,
             'n_xml':len(xml),'n_cpp':len(binary),'books':sum(r[4]==4 for r in xml),'deletes':sum(r[4]==8 for r in xml),
             'review':sum(bool(r[4]&1) for r in xml),'retracted':sum(bool(r[4]&2) for r in xml),
             'missing_or_changed':diff.total(),'extra_or_changed':extra.total(),'ordered':xml==binary,
             'examples':[list(diff)[:2],list(extra)[:2]]}
        info['batches'][str(i)]=rec
        print(i,rec,flush=True)
    run=subprocess.check_output(['./resolve',str(len(files))],cwd=tmp,text=True)
    found=Counter(r for path in (tmp/'years').iterdir() for r in rows(path,False))
    target=Counter(expected(active,vocab))
    info['resolution']={'summary':run,'replacements_xml':update,'effective_deletes_xml':delete_hits,
                        'active_xml':len(active),'expected':target.total(),'actual':found.total(),
                        'missing_or_changed':(target-found).total(),'extra_or_changed':(found-target).total(),
                        'terms':sum(len(r[-1]) for r in target),'examples':[list(target-found)[:2],list(found-target)[:2]]}
    return info

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--full',type=Path,default=Path('full'))
    p.add_argument('--cache',type=Path,help="Optional folder of independently retrieved NNNN.gz and NNNN.md5 files")
    p.add_argument('--files',type=int,nargs='+',default=[1,1000,1335,1779])
    p.add_argument('--output',type=Path,default=Path('auditoria/verificacao.json'))
    args=p.parse_args()
    assert args.files==sorted(set(args.files))
    with tempfile.TemporaryDirectory() as td:
        info=compare(args.full.resolve(),Path(td),args.files,args.cache and args.cache.resolve())
    args.output.write_text(json.dumps(info,indent=2)+'\n')
    print(info['resolution'])
    if any(x['missing_or_changed'] or x['extra_or_changed'] or x.get('archived_matches') is False for x in [*info['batches'].values(),info['resolution']]):raise SystemExit(1)
