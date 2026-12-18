"""Synthetic checks for temporal isolation, resumability, relevance gates and text-only baselines."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import json
import numpy as np
from pipeline.knowledge_engine.store import connect, metadata, digest
from pipeline.knowledge_engine.search_index import build, SearchIndex, IndexUnavailable, index_path
from pipeline.knowledge_engine.retrieval import Retrieval

VOCAB='public/data/mesh-vocabulary.json.gz'
A='D006801';B='D005260';C='D008297'

class SearchIndexTests(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory();self.root=Path(self.t.name);self.db=connect(self.root)
        rows=[(1,2019,'Mitochondrial oxidative stress','Mitochondrial respiration oxidative stress and cellular antioxidant metabolism',True,[A,B]),
              (2,2019,'Glucose metabolism','Insulin glucose diabetes metabolism and mitochondrial respiration pathways',True,[A,B]),
              (3,2019,'Neural plasticity','Synaptic neuroplasticity and memory cognition hippocampus',True,[B,C]),
              (4,2019,'Inflammation no effect','Inflammation immunity no effect and antioxidant activity',True,[A,B]),
              (5,2022,'Future discovery','Mitochondrial oxidative stress and glucose future marker',True,[A,B]),
              (6,2019,'Retracted paper','Mitochondrial respiration oxidative stress and autoimmune disease',False,[A,B]),
              (7,2019,'Antioxidant activity','Antioxidant defense oxidative stress and redox signaling in mitochondria',True,[A])]
        for pmid,year,title,body,eligible,mesh in rows:
            self.db.execute('INSERT INTO articles VALUES (?,?,?,?,?,?,?,?,?,?,?)',[pmid,year,title,(body+' ')*3,'','',[],[],None,None,eligible])
            for mid in mesh:self.db.execute('INSERT INTO article_mesh VALUES (?,?,?,?,?,?)',[pmid,year,mid,mid,False,eligible])
        # Revision changes only via official imports; fixture supplies an explicit synthetic import.
        self.db.execute("INSERT INTO imports VALUES (26,1,'baseline','source','md5',7,'parquet')")
        self.cat=metadata(self.db)
    def tearDown(self):self.db.close();self.t.cleanup()
    def make(self,cutoff=2019,**kw):return build(self.root,self.db,self.cat,cutoff,batch=2,dim=4,sample=5,disk_budget=5,**kw)
    @patch("pipeline.knowledge_engine.search_index.SQL_WINDOW", 2)
    def test_resume_and_integrity(self):
        result=self.make(max_batches=1);self.assertEqual(result['status'],'partial');self.assertEqual(result['written'],2)
        path=index_path(self.root,self.cat,2019)
        self.assertFalse(path.exists())
        with self.assertRaises(IndexUnavailable):SearchIndex(path,self.cat,2019)
        result=self.make();self.assertEqual(result['documents'],5);self.assertEqual(result['trainingDocuments'],5)
        for name,f in result['files'].items():self.assertEqual(digest(path/name),f['sha256'])
        with SearchIndex(path,self.cat,2019) as idx:
            self.assertEqual(idx.ids.tolist(),[1,2,3,4,7]);self.assertEqual(idx.vectors.dtype,np.int8)
            self.assertEqual(idx.fts.execute('SELECT count(*) FROM docs').fetchone()[0],5)
            self.assertEqual(idx.fts.execute('SELECT title FROM docs WHERE rowid=1').fetchone()[0],None)
        self.assertEqual(self.make()['files'],result['files'])
    def test_anchors_counter_and_text_only(self):
        self.make()
        r=Retrieval(self.root,self.db,self.cat,VOCAB)
        try:
            data={'cutoff':2019,'terms':[A,B],'kind':'pair','retrieval':'hybrid','limit':20}
            p=r.evidence(data);self.assertEqual({int(x['pmid']) for x in p['papers']},{1,2,4});self.assertIn('anchored-hybrid',p['retrievalProfile'])
            t=r.evidence({**data,'scope':'text','retrieval':'lexical'});self.assertEqual(t['papers'],[]);self.assertIn('text-lexical',t['retrievalProfile'])
            t=r.evidence({**data,'terms':['oxidative stress','mitochondrial'],'scope':'text','retrieval':'lexical'});self.assertEqual([p['pmid'] for p in t['papers']],['1'])
            q=r.evidence({**data,'kind':'counter'});self.assertEqual([x['pmid'] for x in q['papers']],['4'])
            q=r.evidence({**data,'terms':['impossiblephrase','glucose']});self.assertEqual(q['papers'],[])
            q=r.search({'query':A,'mode':'lexical','cutoff':2019});self.assertEqual(q['papers'],[]) # MeSH IDs never in text index
            for mode in ('lexical','semantic','hybrid'):
                q=r.search({'query':'mitochondrial oxidative stress','mode':mode,'cutoff':2019,'limit':5})
                self.assertTrue(q['papers']);self.assertTrue(all(x['year']<=2019 and x['pmid']!='6' for x in q['papers']))
            self.assertEqual(r.evidence({**data,'retrieval':'auto'})['retrievalProfile'],r.evidence({**data,'retrieval':'lexical'})['retrievalProfile'])
        finally:r.close()
    def test_no_future_statistics_and_stale_revision(self):
        self.make(2022)
        r=Retrieval(self.root,self.db,self.cat,VOCAB)
        q={'terms':[A,B],'cutoff':2019,'kind':'pair','limit':8}
        try:
            with self.assertRaises(IndexUnavailable):r.evidence({**q,'retrieval':'hybrid'})
            p=r.evidence({**q,'retrieval':'auto'});self.assertEqual(json.loads(p['request'])['indexStatus'],'missing-for-cutoff')
            self.assertTrue(all(x['year']<=2019 for x in p['papers']))
        finally:r.close()
        path=index_path(self.root,self.cat,2022)
        with self.assertRaises(IndexUnavailable):SearchIndex(path,self.cat,2019)
        changed={**self.cat,'revision':'a'*64}
        with self.assertRaises(IndexUnavailable):SearchIndex(path,changed,2022)
    def test_quoted_query_and_deterministic_ranking(self):
        self.make()
        with SearchIndex(index_path(self.root,self.cat,2019),self.cat,2019) as idx:
            self.assertEqual(idx.search('mitochondrial " OR * oxidative stress','hybrid',5),idx.search('mitochondrial " OR * oxidative stress','hybrid',5))
            self.assertEqual(idx.search('zzqqxxunfindable','lexical',5),[])
            self.assertEqual(idx.semantic('glucose',10,restrict=[]),[])

if __name__=='__main__':unittest.main()
