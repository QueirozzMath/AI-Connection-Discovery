"""Synthetic tests. No network, local corpus, or model is required."""
import gzip
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import pubmed_ingest as source
import evaluate_temporal as benchmark


XML = """<PubmedArticle><MedlineCitation><PMID>8</PMID>
<DateCompleted><Year>2004</Year></DateCompleted><DateRevised><Year>2010</Year></DateRevised>
<Article><Journal><JournalIssue><PubDate><MedlineDate>Spring 2001</MedlineDate></PubDate>
</JournalIssue></Journal></Article>
<MeshHeadingList><MeshHeading><DescriptorName UI="D1">Topic</DescriptorName>
</MeshHeading></MeshHeadingList></MedlineCitation><PubmedData><History>
<PubMedPubDate PubStatus="pubmed"><Year>2002</Year></PubMedPubDate>
<PubMedPubDate PubStatus="medline"><Year>2005</Year></PubMedPubDate>
</History></PubmedData></PubmedArticle>"""


class ChronologyTests(unittest.TestCase):
    def setUp(self):
        with patch.object(source, "_get", return_value=XML):
            self.record, = source.efetch_records(["8"])

    def load(self, records, *args, **kwargs):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            with gzip.open(path / "rows.gz", "wt") as out:
                for row in records:
                    out.write(json.dumps(row) + "\n")
            with gzip.open(path / "v.gz", "wt") as out:
                json.dump({"version": "test", "descriptors": [["D1", "Topic", ["Z01"]]]}, out)
            return benchmark.load(path / "rows.gz", path / "v.gz", *args, **kwargs)

    def test_completion_is_never_publication(self):
        self.assertIsNone(source._year(ET.fromstring(XML.replace("Spring 2001", "unknown"))))
        self.assertEqual(self.record["year"], 2001)

    def test_clock_delays_eligibility(self):
        for clock, target in [("publication", 2001), ("index", 2005), ("revision", 2010)]:
            years, matrix, allowed, _ = self.load([self.record], clock, matched=True)
            self.assertEqual(years.tolist(), [target])
            self.assertEqual(matrix[years <= 2003].nnz, int(clock == "publication"))
            self.assertTrue(allowed[0])
        self.assertFalse(self.load([self.record])[2][0])

    def test_missing_dates_audited(self):
        other = dict(self.record, pmid="9", chronology=dict(self.record["chronology"], revised=None))
        for clock in ("publication", "index", "revision"):
            audit = {}
            self.load([self.record, other], clock, audit, matched=True)
            self.assertEqual(audit["excluded_missing_dates"], 1)
            self.assertFalse(audit["historical_snapshot"])
        self.assertEqual(len(self.load([self.record, other], "index")[0]), 2)

    def test_legacy_is_rejected(self):
        self.record.pop("chronology")
        with self.assertRaisesRegex(ValueError, "Missing chronology"):
            self.load([self.record], "index")

    def test_duplicate_pmid_rejected_before_exclusions(self):
        with self.assertRaisesRegex(ValueError, "Duplicate PMID"):
            self.load([dict(self.record, chronology={}), dict(self.record, pmid=8)], "index")

    def test_prepublication_cannot_advance_clock(self):
        self.assertEqual(benchmark.event_year(dict(self.record, year=2012), "revision"), 2012)

    def test_missing_followup_or_growth_blocks(self):
        complete = set(range(1993, 2005))
        benchmark.check_coverage(complete, [2000], 4)
        for gap in (1993, 2000, 2003, 2004):
            with self.assertRaisesRegex(ValueError, str(gap)):
                benchmark.check_coverage(complete - {gap}, [2000], 4)
