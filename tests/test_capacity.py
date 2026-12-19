import unittest
from pipeline.knowledge_engine.capacity import estimate
from pipeline.knowledge_engine.scale import GIB


class CapacityTests(unittest.TestCase):
    def setUp(self):
        self.catalog = {"records": 5_000_000, "revision": "frozen"}
        self.disk = {"rootBytes": 6*GIB, "freeBytes": 5*GIB}
        self.audit = {"gatePassed": True, "catalog": self.catalog.copy(),
                      "index": {"documents": 2_000_000, "exactPmidPopulationVerified": True},
                      "disk": {"duckdbBytes": 3*GIB, "parquetBytes": GIB, "indexBytes": 2*GIB}}

    def test_insufficient_space_keeps_existing_index(self):
        r = estimate(self.catalog, self.disk, self.audit, 10_000_000)
        self.assertFalse(r["estimatedFits"])
        self.assertEqual(r["estimated"]["addedDataBytes"], 8*GIB)
        self.assertEqual(r["estimated"]["newIndexBytes"], 10.5*GIB)
        self.assertEqual(r["estimated"]["peakRootBytes"], 28.5*GIB)
        self.assertGreater(r["estimated"]["additionalFreeBytesNeeded"], 0)

    def test_capacity_on_larger_volume(self):
        self.disk["freeBytes"] = 60*GIB
        self.assertTrue(estimate(self.catalog, self.disk, self.audit, 10_000_000)["estimatedFits"])
        self.assertFalse(estimate(self.catalog, self.disk, self.audit, 10_000_000, budget=10)["estimatedFits"])

    def test_reference_mismatch_or_failed_audit(self):
        self.audit["catalog"]["revision"] = "different"
        with self.assertRaises(ValueError):
            estimate(self.catalog, self.disk, self.audit, 10_000_000)
        self.audit["catalog"]["revision"] = "frozen"
        self.audit["gatePassed"] = False
        with self.assertRaises(ValueError):
            estimate(self.catalog, self.disk, self.audit, 10_000_000)

    def test_no_rebuild_at_same_target(self):
        r = estimate(self.catalog, self.disk, self.audit, 5_000_000, reserve=2)
        self.assertTrue(r["estimatedFits"])
        self.assertEqual(r["estimated"]["peakRootBytes"], self.disk["rootBytes"])
