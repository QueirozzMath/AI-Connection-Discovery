import itertools as it
import sys
import unittest
from pathlib import Path
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'research/pubmed2026/extension'))
from motif import motif
from residual import evaluate

class TimingTests(unittest.TestCase):
    def test_uniform_null(self):
        edges=list(it.combinations(range(5),2))
        for m in [2,3,5,10]:
            self.assertAlmostEqual(np.mean([motif(5,x)[1] for x in it.combinations(edges,m)]),0)

    def test_motif_extremes(self):
        self.assertEqual(motif(5,[(0,1),(0,2)])[0],1)
        self.assertEqual(motif(5,[(0,1),(2,3)])[0],0)
        self.assertTrue(np.isnan(motif(5,[(0,1)])[0]))

    def test_tied_scores(self):
        ap,p=evaluate(np.array([[1,0],[0,0],[1,0]]),np.ones(3),np.array([2,0,1]))
        self.assertAlmostEqual(ap[0],2/3)
        self.assertTrue(np.isnan(ap[1]))
        self.assertEqual(p[1],0)

    def test_illustration(self):
        m=np.array([[0,6,0,0,0],[6,0,9,3,0],[0,9,0,0,3],[0,3,0,0,9],[0,0,3,9,0]],float)
        q=(m>0)*6.
        np.testing.assert_array_equal(m.sum(1),q.sum(1))
        walk=lambda x:(x/x.sum(0))@x
        np.testing.assert_allclose(walk(m)[0,2:4],[3,1])
        np.testing.assert_allclose(walk(q)[0,2:4],[2,2])

if __name__=='__main__':unittest.main()
