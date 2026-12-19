"""Regression checks for the retrospective bibliographic benchmark."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from scipy import sparse
from sklearn.metrics import roc_auc_score

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import evaluate_temporal as temporal
from temporal_embeddings import enclosing_graphs, transe


class TemporalBenchmarkTests(unittest.TestCase):
    def test_source_of_truth_precedes_labels(self):
        # One broad intermediary joins every topic. Future documents supply pairs.
        past = [[0, i] for i in range(1, 19) for _ in range(15)]
        future = [[i,j] for i in range(1,19) for j in range(i+1,19)]
        def data(subset):
            docs = past + subset
            matrix = np.zeros((len(docs),19), dtype=np.int32)
            for k,row in enumerate(docs):
                matrix[k,row] = 1
            years = np.array([1996]*len(past) + [2004]*len(subset))
            return (years,sparse.csr_matrix(matrix),np.ones(19,dtype=bool),"fixture")
        # Embeddings are functions solely of the supplied pre-cutoff adjacency.
        with patch.object(temporal,"node2vec",side_effect=lambda adj,seed: np.eye(adj.shape[0])), \
             patch.object(temporal,"transe",side_effect=lambda adj,pairs,seed: np.zeros(len(pairs))), \
             patch.object(temporal,"enclosing_graphs",return_value=()):
            a = temporal.snapshot(data(future[::2]),2000,75,17)
            b = temporal.snapshot(data(future[1::2]),2000,75,17)
        for name in ("x","pairs","node_features","ra_supported","ra_specific","n2v"):
            np.testing.assert_array_equal(getattr(a,name),getattr(b,name))
        self.assertTrue(np.array_equal(a.y,~b.y))
        self.assertTrue(np.all(a.ra_specific==0))
        self.assertTrue(np.all(a.ra_supported>0))
        self.assertEqual(a.meta["degree_p90"],1)

    def test_delong_preserves_ties_and_pairing(self):
        y = np.array([0,1,0,1,0,1],dtype=bool)
        first = np.array([.5,.7,.5,.2,.1,.5])
        second = np.array([.1,.4,.5,.7,.5,.5])
        def influence(p):
            comp = (p[y,None]>p[None,~y]) + .5*(p[y,None]==p[None,~y])
            return comp.mean(1),comp.mean(0)
        a,b = influence(first)
        c,d = influence(second)
        se = np.sqrt(np.var(a-c,ddof=1)/y.sum()+np.var(b-d,ddof=1)/(~y).sum())
        out = temporal.paired_delong(y,first,second)
        self.assertAlmostEqual(out["standard_error"],se)
        self.assertAlmostEqual(out["delta_auc"],roc_auc_score(y,first)-roc_auc_score(y,second))

    def test_enclosure_marks_endpoints_bridge_and_padding(self):
        graph = sparse.csr_matrix([[0,1,0,0],[1,0,1,0],[0,1,0,1],[0,0,1,0]])
        adj,lab = enclosing_graphs(graph,np.array([[0,2]]),17)
        self.assertEqual(lab[0,:4].tolist(),[1,1,2,0])
        self.assertEqual(int(np.diag(adj[0]).sum()),4)
        self.assertFalse(adj[0,0,1])

    def test_translation_embedding_handles_universal_neighbor(self):
        graph = sparse.csr_matrix([[0,1,1,1],[1,0,1,0],[1,1,0,0],[1,0,0,0]])
        p = transe(graph,np.array([[1,3],[3,1]]),17)
        self.assertTrue(np.isfinite(p).all())
        self.assertAlmostEqual(p[0],p[1])


if __name__ == "__main__":
    unittest.main()

class BridgeAuditTest(unittest.TestCase):
    def test_filter_and_ties(self):
        from bridge_audit import compare
        y = np.arange(101) % 2 == 0
        result = compare(y, np.arange(101), np.r_[np.ones(100), 0])
        self.assertEqual(result["eligible"], 100)
        self.assertEqual(result["specific"]["p50"], .5)
        self.assertEqual(result["ra"]["p100"], .5)
        with self.assertRaises(ValueError):
            compare(y, np.arange(101), y.astype(float))
