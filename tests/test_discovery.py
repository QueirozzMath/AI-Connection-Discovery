"""Synthetic graph cannot leak future evidence or bypass support / revision gates."""
from pathlib import Path
import tempfile
import unittest
from pipeline.knowledge_engine.store import connect, metadata
from pipeline.knowledge_engine.discovery import discover, validate_plan, concepts, RevisionMismatch

VOCAB='public/data/mesh-vocabulary.json.gz'
A,B,C,D,E,H,F='D018384','D008928','D000079','D006427','D065852','D006801','D007249'

class DiscoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(); self.db=connect(Path(self.temp.name))
        p=0
        rows=[(A,B,3,2022),(B,C,3,2022),(C,D,3,2023),(D,E,3,2023),
              (A,H,3,2023),(H,E,3,2023),(A,F,1,2023),(F,E,3,2023),(A,E,2,2024)]
        for x,y,n,year in rows:
            for _ in range(n):
                p+=1
                self.db.execute('INSERT INTO articles VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                    [p,year,'Fixture','A synthetic abstract. '*9,'','',[],[],None,None,True])
                for m in (x,y):self.db.execute('INSERT INTO article_mesh VALUES (?,?,?,?,?,?)',[p,year,m,m,False,True])
        self.db.execute('INSERT INTO node_year SELECT year,mesh_id,count(*),count(*) FROM article_mesh GROUP BY year,mesh_id')
        self.db.execute('''INSERT INTO pair_year SELECT x.year,x.mesh_id,y.mesh_id,count(*),count(*)
            FROM article_mesh x JOIN article_mesh y ON x.pmid=y.pmid AND x.mesh_id<y.mesh_id
            GROUP BY x.year,x.mesh_id,y.mesh_id''')
        self.db.execute("INSERT INTO imports VALUES (26,1,'baseline','source','md5',?,'parquet')",[p])
        self.cat=metadata(self.db)
        self.base={'a':A,'c':E,'cutoff':2023,'revision':self.cat['revision']}
    def tearDown(self):self.db.close(); self.temp.cleanup()
    def discover(self,**kw):return discover(self.db,{**self.base,**kw},self.cat,VOCAB)
    def validate(self,path,**kw):
        return validate_plan(self.db,{'path':path,'cutoff':2023,'revision':self.cat['revision'],**kw},self.cat,VOCAB)
    def test_four_hops_and_no_future(self):
        r=self.discover()
        self.assertEqual(r['directCooccurrence'],0)
        p=r['candidates'][0]['plans'][0]
        self.assertEqual([n['id'] for n in p['nodes']],[A,B,C,D,E])
        self.assertEqual(p['hops'],4);self.assertEqual(p['distinctPmids'],12)
        self.assertEqual(p,self.validate([A,B,C,D,E])['plan'])
        allids=[int(i) for arm in p['arms'] for i in arm]
        self.assertTrue(all(i<=22 for i in allids))
        self.assertEqual(self.discover(maxHops=3)['candidates'],[])
        self.assertEqual(self.discover(cutoff=2024)['status'],'directly-observed-in-corpus')
        self.assertTrue(self.discover(cutoff=2024,novelOnly=False)['candidates'])
    def test_open_and_revision(self):
        r=self.discover(c=None)
        self.assertEqual(r,self.discover(c=None))
        self.assertTrue(any(c['target']['id']==E for c in r['candidates']))
        self.assertTrue(all(c['directCooccurrence']==0 for c in r['candidates']))
        self.assertEqual(concepts(self.db,{'query':'oxidative stress','cutoff':2023},self.cat,VOCAB)['items'][0]['id'],A)
        with self.assertRaises(RevisionMismatch):self.discover(revision='old')
        with self.assertRaises(RevisionMismatch):self.validate([A,B,C,D,E],revision='old')
    def test_reject_floors_hubs_and_cycles(self):
        for path in ([A,H,E],[A,F,E],[A,B,A],[A,E]):
            with self.assertRaises(ValueError):self.validate(path)
        with self.assertRaises(ValueError):self.validate([A,B,C,D,E],cutoff=2024)

if __name__=='__main__':unittest.main()
