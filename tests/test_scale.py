"""Synthetic scale-controller tests; no network or real XML claims."""
import gzip
import io
import json
from pathlib import Path
import pickle
import shutil
import tempfile
import unittest
from urllib.error import HTTPError
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from pipeline.knowledge_engine.store import connect, digest, metadata
from pipeline.knowledge_engine.scale import baseline_manifest, can_start, existing_prefix, fetch_file, pin_manifest, run, GIB, STATUS
from test_knowledge_engine import article, A, B, C
from pipeline.knowledge_engine.scale_gate import gate
from pipeline.knowledge_engine.search_index import build

FILES=[f'pubmed26n{i:04}.xml.gz' for i in range(1,4)]


class ScaleTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)/'lake'
        self.source=Path(self.tmp.name)/'source';self.source.mkdir()
        for f,xml in zip(FILES,[article(1,2018,[A,B])+article(2,2018,[A,C]),
                                 article(2,2019,[B,C])+article(3,2019,[A,B]),
                                 article(4,2020,[B,C])+article(5,2020,[A,B])]):
            with gzip.open(self.source/f,'wt') as stream:stream.write('<PubmedArticleSet>'+xml+'</PubmedArticleSet>')
    def tearDown(self):self.tmp.cleanup()
    def fetch(self,name,raw):
        raw.mkdir(parents=True,exist_ok=True)
        path=raw/name;shutil.copyfile(self.source/name,path)
        return path,digest(path,'md5')
    def go(self,**kw):
        args=dict(edition=2026,target=4,max_files=8,budget=10,reserve=2,headroom=.5)
        args.update(kw)
        with patch('pipeline.knowledge_engine.scale.listing',return_value=FILES),patch('pipeline.knowledge_engine.scale.fetch_file',side_effect=self.fetch):
            return run(self.root,**args)
    def test_goal_exact_resume_and_no_duplicate(self):
        r=self.go(max_files=1)
        self.assertEqual((r['records'],r['nextBatch'],r['reason']),(2,2,'session-file-limit'))
        r=self.go(max_files=1)
        self.assertEqual((r['records'],r['nextBatch'],r['reason']),(3,3,'session-file-limit'))
        r=self.go()
        self.assertEqual((r['records'],r['goalReached'],r['reason']),(5,True,'target-reached'))
        self.assertTrue(r['baselineComplete'])
        self.assertEqual(json.loads((self.root/STATUS).read_text())['revision'],r['revision'])
        with connect(self.root,readonly=True) as db:
            self.assertEqual(db.execute('SELECT count(*),count(DISTINCT pmid) FROM articles').fetchone(),(5,5))
        self.assertEqual(self.go()['sessionBatches'],0)
    def test_manifest_pin_and_gap_reject(self):
        self.go(max_files=1)
        with connect(self.root) as db:
            self.assertEqual(existing_prefix(db,baseline_manifest(FILES,2026)),1)
            with self.assertRaises(ValueError):pin_manifest(self.root,db,baseline_manifest(FILES[:2],2026))
            db.execute('UPDATE imports SET batch=2')
            with self.assertRaises(ValueError):existing_prefix(db,baseline_manifest(FILES,2026))
        with self.assertRaises(ValueError):baseline_manifest(FILES[1:],2026)
        with self.assertRaises(ValueError):baseline_manifest(FILES,2027)
    def test_disk_guard(self):
        self.assertFalse(can_start({'rootBytes':8*GIB,'freeBytes':10*GIB},9,2,2))
        self.assertFalse(can_start({'rootBytes':0,'freeBytes':3*GIB},9,2,2))
        self.assertTrue(can_start({'rootBytes':0,'freeBytes':4*GIB},9,2,2))
        with patch('pipeline.knowledge_engine.scale.can_start',return_value=False):
            r=self.go()
        self.assertEqual((r['records'],r['reason'],r['nextBatch']),(0,'disk-guard',1))
    def test_gate_distinguishes_partial_from_indexed_target(self):
        r=self.go()
        report=gate(self.root,target=10,span=100)
        self.assertTrue(report['integrityPassed'])
        self.assertFalse(report['targetReached'] or report['gatePassed'])
        self.assertEqual(report['integrity']['uniquePmids'],5)
        self.assertEqual(report['integrity']['pairEvents'],5)
        with connect(self.root,readonly=True) as db:
            build(self.root,db,metadata(db),2020,batch=2,dim=2,sample=4,disk_budget=5)
        report=gate(self.root,target=5,span=100)
        self.assertTrue(report['targetReached'] and report['index']['ready'] and report['gatePassed'])
        with connect(self.root) as db:db.execute("UPDATE pair_year SET weight=weight+1")
        with self.assertRaises(ValueError):gate(self.root,target=5,span=100)
    def test_ordered_staging_and_staged_resume(self):
        def local_pool(max_workers,mp_context):return ThreadPoolExecutor(max_workers=max_workers)
        with patch('pipeline.knowledge_engine.scale.ProcessPoolExecutor',side_effect=local_pool):
            r=self.go(target=2,max_files=3,headroom=1,stage_workers=2)
        self.assertEqual((r['records'],r['completedBatches'],r['goalReached']),(2,1,True))
        self.assertEqual(len(list((self.root/'events').rglob('*.parquet'))),1)
        # Second staged file remains outside the authoritative ledger and is reused.
        self.assertTrue((self.root/'staged'/'events'/'edition=26'/'batch=00002.parquet').exists())
        r=self.go(target=3)
        self.assertEqual((r['records'],r['completedBatches']),(3,2))
        self.assertFalse((self.root/'staged'/'events'/'edition=26'/'batch=00002.parquet').exists())
    def test_failure_resume_and_prefetch(self):
        with patch('pipeline.knowledge_engine.scale.apply_batch',side_effect=RuntimeError('fixture failure')):
            with self.assertRaises(RuntimeError): self.go()
        r=json.loads((self.root/STATUS).read_text())
        self.assertEqual((r['records'],r['reason'],r['nextBatch']),(0,'error',1))
        self.assertTrue((self.root/'raw'/FILES[0]).exists())
        r=self.go(target=100000,max_files=2,prefetch=True)
        self.assertEqual((r['records'],r['nextBatch'],r['sessionBatches']),(3,3,2))
        self.assertEqual(list((self.root/'raw').glob('*.xml.gz')),[])
        r=self.go(complete=True)
        self.assertTrue(r['baselineComplete'] and r['goalReached'])

    def test_pubmed_503_full_range_preserves_checksum(self):
        source = self.source / FILES[0]
        expected = digest(source, 'md5')
        ranges = []

        def open_request(request, *, timeout):
            requested_range = request.get_header('Range')
            ranges.append(requested_range)
            if requested_range is None:
                raise HTTPError(request.full_url, 503, 'Unavailable', {}, io.BytesIO())
            payload = expected.encode() if request.full_url.endswith('.md5') else source.read_bytes()
            response = io.BytesIO(payload)
            response.status = 206
            return response

        with patch('pipeline.pubmed_bulk.urllib.request.urlopen', side_effect=open_request):
            downloaded, checksum = fetch_file(FILES[0], self.root / 'raw')

        self.assertEqual(ranges, [None, 'bytes=0-', None, 'bytes=0-'])
        self.assertEqual(checksum, expected)
        self.assertEqual(downloaded.read_bytes(), source.read_bytes())

    def test_http_failure_remains_serializable_and_respects_retry_after(self):
        url = f'https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/{FILES[0]}.md5'
        with (self.source / FILES[0]).open('rb') as response:
            error = HTTPError(url, 503, 'Unavailable', {'Retry-After': '30'}, response)
            with patch('pipeline.pubmed_bulk.urllib.request.urlopen', side_effect=error) as download:
                with self.assertRaisesRegex(RuntimeError, 'HTTP Error 503.*Retry-After: 30') as failure:
                    fetch_file(FILES[0], self.root / 'raw')

        download.assert_called_once()
        transferred = pickle.loads(pickle.dumps(failure.exception))
        self.assertEqual(str(transferred), str(failure.exception))

if __name__=='__main__':unittest.main()
