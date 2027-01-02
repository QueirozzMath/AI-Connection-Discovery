"""Prepare claim tests independently of model scores. Use the same folder as retro.mjs."""
from pathlib import Path
import sys,subprocess,json,gzip,xml.etree.ElementTree as ET
folder=Path(sys.argv[1])
# PMID, year before first publication, endpoints, prediction, expected benefit
cases=[
('1677062',1990,'Folic Acid','Neural Tube Defects','Folic acid supplementation reduces recurrence of neural tube defects in high-risk pregnancies.',True),
('11832527',2001,'Metformin','Diabetes Mellitus, Type 2','Metformin reduces the incidence of diabetes in people at high risk.',True),
('26551272',2014,'Blood Pressure','Cardiovascular Diseases','An intensive systolic blood pressure target reduces major cardiovascular events in high-risk patients without diabetes.',True),
('7968073',1993,'Simvastatin','Coronary Disease','Simvastatin improves survival in patients with coronary heart disease.',True),
('30221597',2017,'Aspirin','Cardiovascular Diseases','Low-dose aspirin significantly reduces cardiovascular disease in healthy older adults.',False),
('30415629',2017,'Vitamin D','Neoplasms','Vitamin D supplementation reduces the incidence of invasive cancer compared with placebo.',False),
('30415637',2017,'Fatty Acids, Omega-3','Cardiovascular Diseases','Marine omega-3 supplementation reduces major cardiovascular events compared with placebo.',False),
('15769967',2004,'Vitamin E','Neoplasms','Long-term vitamin E supplementation prevents cancer in patients with vascular disease or diabetes.',False)]
paths=json.load(open(folder/'paths.json'))
ids=sorted(set([c[0] for c in cases]+[pid for c in paths for _,pid in c['later']]))
xml=subprocess.check_output(['curl','-fsSL','--retry','2','https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id='+','.join(ids)])
papers={}
for x in ET.fromstring(xml).findall('PubmedArticle/MedlineCitation'):
    pid=x.findtext('PMID')
    years=[int(v.text) for tag in ['Article/ArticleDate/Year','Article/Journal/JournalIssue/PubDate/Year'] for v in x.findall(tag)]
    types=[v.text for v in x.findall('Article/PublicationTypeList/PublicationType')]
    paragraphs=[''.join(v.itertext()) for v in x.findall('Article/Abstract/AbstractText')]
    if years and pid in ids and not any('retract' in t.lower() for t in types):
        papers[pid]=dict(pmid=pid,year=min(years),abstract=' '.join(paragraphs),publication_types=types)
corpus=json.load(gzip.open('public/data/corpus.json.gz'))
idx={c[1]:i for i,c in enumerate(corpus['concepts'])}
out=[]
for pid,cut,a,c,claim,positive in cases:
    p=papers[pid]
    assert p['year']>cut
    text=p['abstract'].split(' (Funded')[0]
    if pid=='1677062':quote=text[text.index('27 of these'):text.index('The other vitamins showed')].strip()
    elif pid=='7968073':quote=text[text.index('This study shows'):]
    elif pid=='11832527':quote=text[text.index('Lifestyle changes and treatment'):]
    else:quote=text.strip().rstrip('.').split('. ')[-1]+'.'
    assert quote in text and len(quote)>30
    direct=sum(year<=cut and idx.get(a) in terms and idx.get(c) in terms for _,year,_,terms in corpus['articles'])
    ranks=[i['rank'] for i in json.load(open(f'public/data/discovery/{cut}.json'))['items'] if {i['a'],i['c']}=={a,c}]
    out.append(dict(pmid=pid,year=p['year'],cut=cut,a=a,c=c,positive=positive,claim=claim,quote=quote,direct=direct if a in idx and c in idx else None,rank=min(ranks,default=None)))
json.dump(dict(cases=out,papers=papers),open(folder/'claims.json','w'))
