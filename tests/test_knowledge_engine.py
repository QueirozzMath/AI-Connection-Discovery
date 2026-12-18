"""Synthetic invariants: no fixture is misrepresented as a real benchmark."""
from pathlib import Path
import gzip
import hashlib
import json
import tempfile
import unittest
from pipeline.knowledge_engine.store import connect,convert,apply_batch,digest,metadata
from pipeline.knowledge_engine.queries import graph,evidence,articles,neighbors,overview,bridges
from pipeline.knowledge_engine.export_atlas import export

ROOT=Path(__file__).resolve().parents[1]
VOCAB=str(ROOT/"public/data/mesh-vocabulary.json.gz")
LAYOUT=str(ROOT/"public/data/graph-2018.json")
A="D008055" # Lipids
B="D006331" # Heart
C="D006801" # Humans
def article(p,year,mesh,abstract=None,retracted=False):
    abstract=abstract if abstract is not None else ("Lipids and heart are associated in a study. "*5)
    types="Retracted Publication" if retracted else "Journal Article"
    headings="".join(f'<MeshHeading><DescriptorName UI="{mid}" MajorTopicYN="N">{mid}</DescriptorName></MeshHeading>' for mid in mesh)
    return f"""<PubmedArticle><MedlineCitation><PMID>{p}</PMID><Article>
       <ArticleTitle>Study {p}</ArticleTitle><Journal><JournalIssue><PubDate><Year>{year}</Year></PubDate></JournalIssue></Journal>
       <Abstract><AbstractText>{abstract}</AbstractText></Abstract><PublicationTypeList><PublicationType>{types}</PublicationType></PublicationTypeList>
       </Article><MeshHeadingList>{headings}</MeshHeadingList></MedlineCitation></PubmedArticle>"""

class KnowledgeEngine(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory()
        self.root=Path(self.t.name)
        self.db=connect(self.root)
    def tearDown(self): self.db.close();self.t.cleanup()
    def file(self,n,xml):
        p=self.root/f"pubmed26n{n:04}.xml.gz"
        with gzip.open(p,"wt") as f:f.write("<PubmedArticleSet>"+xml+"</PubmedArticleSet>")
        return p
    def imp(self,n,xml,kind="baseline",gap=False):
        p=self.file(n,xml);md5=digest(p,"md5")
        q,sha,count=convert(p,self.root,md5)
        return apply_batch(self.db,q,26,n,kind,sha,md5,count,gap)
    def init(self):
        self.imp(1,article(9,2018,[A,B,A])+article(10,2018,[A,B])+article(21,2022,[A,C])+
                 article(22,2017,[A,B],retracted=True)+article(23,2017,[B,C],abstract="Too short."))
        self.db.execute("INSERT INTO settings VALUES ('baseline_expected','1')")
    def test_counts_and_update_delete(self):
        self.init()
        self.assertEqual(self.db.execute("SELECT sum(weight),sum(evidence) FROM pair_year").fetchone(),(5,3))
        self.assertEqual(metadata(self.db)["evidenceArticles"],3)
        self.assertTrue(metadata(self.db)["baselineComplete"])
        self.imp(2,article(9,2016,[A,C])+article(9,2015,[B,C])+"<DeleteCitation><PMID>10</PMID></DeleteCitation>","update")
        self.assertEqual(self.db.execute("SELECT count(*) FROM articles").fetchone()[0],4)
        self.assertEqual(self.db.execute("SELECT year FROM articles WHERE pmid=9").fetchone()[0],2015)
        self.assertEqual(self.db.execute("SELECT sum(weight),sum(evidence) FROM pair_year").fetchone(),(4,2))
        self.assertEqual(self.db.execute("SELECT count(*) FROM pair_year WHERE weight<=0 OR evidence>weight").fetchone()[0],0)
        p=self.root/"pubmed26n0002.xml.gz";md5=digest(p,"md5");q,sha,n=convert(p,self.root,md5)
        self.assertEqual(apply_batch(self.db,q,26,2,"update",sha,md5,n),"skipped")
    def test_disjoint_baseline_fast_path_and_overlap_fallback(self):
        self.imp(1,article(1,2018,[A,B])+article(2,2018,[A,C]))
        self.imp(2,article(3,2019,[A,B])+article(4,2019,[B,C]))
        self.assertEqual(self.db.execute("SELECT count(*),count(DISTINCT pmid) FROM articles").fetchone(),(4,4))
        self.assertEqual(self.db.execute("SELECT sum(weight),sum(evidence) FROM pair_year").fetchone(),(4,4))
        self.imp(3,article(2,2020,[B,C])+article(5,2020,[A,C]))
        self.assertEqual(self.db.execute("SELECT count(*),count(DISTINCT pmid) FROM articles").fetchone(),(5,5))
        self.assertEqual(self.db.execute("SELECT sum(weight),sum(evidence) FROM pair_year").fetchone(),(5,5))
        self.assertEqual(self.db.execute("SELECT year FROM articles WHERE pmid=2").fetchone(),(2020,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM article_mesh WHERE pmid=2").fetchone(),(2,))
        self.imp(4,"<DeleteCitation><PMID>1</PMID></DeleteCitation>"+article(6,2021,[A,B]))
        self.assertEqual(self.db.execute("SELECT count(*),count(DISTINCT pmid) FROM articles").fetchone(),(5,5))
        self.assertEqual(self.db.execute("SELECT sum(weight),sum(evidence) FROM pair_year").fetchone(),(5,5))
        self.assertFalse(self.db.execute("SELECT 1 FROM articles WHERE pmid=1").fetchone())
    def test_future_retracted_empty_and_pagination(self):
        self.init(); cat=metadata(self.db)
        out=evidence(self.db,{"terms":[A,B],"kind":"pair","cutoff":2018,"limit":5},cat,VOCAB)
        self.assertEqual({p["pmid"] for p in out["papers"]},{"9","10"})
        self.assertEqual(out["revision"],cat["revision"])
        a=articles(self.db,{"start":2017,"end":2018,"meshIds":[A]},cat,VOCAB)
        self.assertEqual(a["total"],3)
        g=graph(self.db,{"start":2017,"end":2018,"limit":4},cat,VOCAB,LAYOUT)
        self.assertEqual(g["meta"]["n_articles"],4)
        self.assertEqual(sum(g["edgeEvidence"]),2)
        self.assertEqual(neighbors(self.db,{"start":2017,"end":2018,"meshId":A},cat,VOCAB)["items"][0]["evidence"],2)
        self.assertTrue(overview(self.db,{"start":2017,"end":2018},cat,VOCAB)["items"])
        with self.assertRaises(ValueError): evidence(self.db,{"terms":[""],"kind":"pair","cutoff":2018,"limit":5},cat,VOCAB)
    def test_bridge_floor_and_export(self):
        # C generic endpoint allowed, B non-generic bridge; future direct pair not counted.
        self.imp(1,article(1,2018,[A,B])+article(2,2018,[A,B])+article(3,2018,[B,C])+article(4,2018,[B,C])+article(5,2022,[A,C]))
        cat=metadata(self.db)
        report=bridges(self.db,{"a":A,"c":C,"cutoff":2018},cat,VOCAB)
        self.assertEqual(report["directCooccurrence"],0)
        self.assertEqual([n["id"] for n in report["plans"][0]["nodes"]],[A,B,C])
        self.assertEqual(report["plans"][0]["evidenceCounts"],[2,2])
        path=export(self.db,cat,self.root/"atlas",2018,2018,VOCAB,LAYOUT)
        self.assertTrue((path/"manifest.json").exists())
        self.assertNotIn("abstract",(path/"graph.json").read_text())
        with self.assertRaises(FileExistsError): export(self.db,cat,self.root/"atlas",2018,2018,VOCAB,LAYOUT)
    def test_gap_checksum_and_no_partial_updates(self):
        p=self.file(2,article(1,2018,[A,B]))
        with self.assertRaises(ValueError): convert(p,self.root,"0"*32)
        md5=digest(p,"md5");q,sha,n=convert(p,self.root,md5)
        with self.assertRaises(ValueError): apply_batch(self.db,q,26,2,"baseline",sha,md5,n)
        self.assertEqual(apply_batch(self.db,q,26,2,"baseline",sha,md5,n,True),"imported")
        self.assertFalse(metadata(self.db)["baselineComplete"])
        with self.assertRaises(ValueError): self.imp(3,article(2,2019,[A,B]),"update")
        self.assertEqual(self.db.execute("SELECT count(*) FROM articles").fetchone()[0],1)
if __name__=="__main__":unittest.main()
