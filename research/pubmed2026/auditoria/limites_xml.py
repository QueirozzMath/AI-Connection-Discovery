"""Synthetic boundary cases for extract.cpp and resolve.cpp, separate from real comparisons."""
from pathlib import Path
import subprocess, tempfile, gzip, shutil
from verifica_xml import rows, parse

def article(date,pmid=1):
    return f"""<PubmedArticle><MedlineCitation><PMID>{pmid}</PMID>
    <DateCompleted><Year>2004</Year></DateCompleted>
    <Article><Journal><JournalIssue><PubDate><MedlineDate>{date}</MedlineDate></PubDate>
    </JournalIssue></Journal><ArticleTitle>Example</ArticleTitle></Article>
    <MeshHeadingList><MeshHeading><DescriptorName UI="D006801" MajorTopicYN="N">Humans</DescriptorName></MeshHeading></MeshHeadingList>
    </MedlineCitation><PubmedData><History><PubMedPubDate PubStatus="medline"><Year>2005</Year></PubMedPubDate>
    </History></PubmedData></PubmedArticle>"""

def main():
    full=Path('full').resolve()
    with tempfile.TemporaryDirectory() as directory:
        d=Path(directory)
        for sub in ('years','cache','data'):(d/sub).mkdir()
        shutil.copyfile(full/'vocab.tsv',d/'vocab.tsv')
        for prog in ['extract','resolve']:
            subprocess.run(['g++','-O2','-std=c++17',str(full/(prog+'.cpp')),'-o',str(d/prog),*(['-l:libdeflate.so.0'] if prog=='extract' else [])],check=True)
        for n,payload in enumerate([article('Spring 2001')+article('2001 Dec-2002 Jan',2)+article('2000',3),
                                     article('2001',3)+'<DeleteCitation><PMID>2</PMID></DeleteCitation>'],1):
            src=d/f'{n}.gz';out=d/'data'/f'{n:04}'
            with gzip.open(src,'wt') as f:f.write('<PubmedArticleSet>'+payload+'</PubmedArticleSet>')
            with out.open('wb') as f:subprocess.run(['./extract',str(src)],cwd=d,stdout=f,check=True)
            print('XML',list(parse(src)),flush=True)
            print('CPP',list(rows(out,True)),flush=True)
        subprocess.run(['./resolve','2'],cwd=d,check=True)
        print('Year files',[(p.name,list(rows(p,False))) for p in (d/'years').iterdir()])
if __name__=='__main__':main()
