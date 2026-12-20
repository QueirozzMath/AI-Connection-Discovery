"""Small independent checks of MESH1, exposure controls and graph scoring."""

import itertools
import unittest

import numpy as np
from atlas_check import test_graph as check_numeric
from atlas_swap import swap
from atlas_trial import unpack


class Tests(unittest.TestCase):
    def test_values(self):
        self.assertEqual(
            unpack(bytes([0, 1, 127, 128, 1, 129, 128, 1])).tolist(),
            [0, 1, 127, 128, 16385],
        )
        with self.assertRaises(AssertionError):
            unpack(bytes([1, 128]))
        check_numeric()

    def test_swap(self):
        rng = np.random.default_rng(12)
        n, k = 18, 4
        allowed = rng.random((n, 35)) < 0.6
        y = rng.random(allowed.shape) < 0.4
        p, q = [
            np.stack([rng.choice(np.flatnonzero(a), k, replace=False) for a in allowed])
            for _ in range(2)
        ]
        for other in (None, q):
            actual = swap(allowed, y, p, other)
            total = before = after = 0
            slots = set()
            for i, j in itertools.combinations(range(n), 2):
                for r in range(k):
                    ok = True
                    for policy in [p] if other is None else [p, other]:
                        u, v = policy[i, r], policy[j, r]
                        ok &= (
                            allowed[i, v]
                            and allowed[j, u]
                            and v not in policy[i]
                            and u not in policy[j]
                        )
                    if not ok:
                        continue
                    u, v = p[i, r], p[j, r]
                    total += 1
                    slots.update(((i, r), (j, r)))
                    before += int(y[i, u]) + int(y[j, v])
                    after += int(y[i, v]) + int(y[j, u])
            self.assertEqual(
                actual,
                dict(pairs=total, slots=len(slots), original=before, swapped=after),
            )

    def test_popularity_order(self):
        allowed = np.ones((4, 7), bool)
        np.fill_diagonal(allowed, False)
        picks = np.array([np.flatnonzero(a)[:2] for a in allowed])
        self.assertEqual(swap(allowed, allowed, picks)["pairs"], 0)


if __name__ == "__main__":
    unittest.main()
