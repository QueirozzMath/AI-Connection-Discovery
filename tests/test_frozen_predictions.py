from io import StringIO
import unittest
from research.pubmed2026.prospectivo.score import score

class ForecastTest(unittest.TestCase):
    def test_no_cross_article_or_duplicate_credit(self):
        predictions = StringIO("query,rank,H,S,count\nA,1,B,C,D\nB,1,C,A,D\n")
        articles = StringIO("pmid,mesh\n1,A\n1,C\n2,A\n2,C\n3,B\n3,D\n")
        self.assertEqual(score(predictions, articles).tolist(),
                         [[[False, True, False]], [[False, False, True]]])
