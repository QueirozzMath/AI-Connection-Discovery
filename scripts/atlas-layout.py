"""Compute a reusable organic MeSH projection with igraph DrL, offline."""
import argparse
import gzip
import json
import math
from pathlib import Path
import random

import igraph as ig
import numpy as np


def layout(root: Path):
    def read(name):
        with gzip.open(root / name, "rt") as file:
            return json.load(file)

    atlas = read("archive/mesh-overview.json.gz")
    vocab = read("mesh-vocabulary.json.gz")
    size = len(atlas["nodes"])
    by_id = {mid: i for i, (mid, _) in enumerate(atlas["nodes"])}
    trees = {t: by_id[int(mid[1:])] for mid, _, ts, _ in vocab["descriptors"] for t in ts}
    weights = {}
    for a, b, pubs in atlas["edges"]:
        n_a, n_b = atlas["nodes"][a][1], atlas["nodes"][b][1]
        weights[tuple(sorted((a, b)))] = 0.16 + 4 * math.sqrt(pubs / math.sqrt(n_a * n_b))
    for code, child in trees.items():
        parent = trees.get(code.rpartition(".")[0])
        if parent is not None and parent != child:
            key = tuple(sorted((child, parent)))
            weights[key] = weights.get(key, 0) + 0.28

    graph = ig.Graph(n=size, edges=list(weights))
    graph.es["strength"] = list(weights.values())
    indices = sorted(max(graph.connected_components(), key=len))
    giant = graph.induced_subgraph(indices)
    ig.set_random_number_generator(random.Random(2026))
    xy = np.asarray(giant.layout_drl(weights="strength").coords)
    # Rotate the longest axis toward the horizontal and soften extreme outliers.
    xy -= np.median(xy, axis=0)
    _, _, axes = np.linalg.svd(xy, full_matrices=False)
    xy = xy @ axes.T
    xy[:, 0] *= 1 if xy[0, 0] > 0 else -1
    xy[:, 1] *= 1 if xy[0, 1] > 0 else -1
    radius = np.linalg.norm(xy, axis=1)
    fence = np.quantile(radius, 0.98)
    xy *= (np.minimum(radius, fence + np.sqrt(np.maximum(radius - fence, 0))) /
           np.maximum(radius, 1e-8))[:, None]
    xy *= 94 / max(np.ptp(xy, axis=0))
    result = np.zeros((size, 2))
    result[indices] = xy
    outside = sorted(set(range(size)) - set(indices))
    # Keep descriptors without a path into the main component individually selectable.
    for k, index in enumerate(outside):
        angle = k * 2.3999632297
        r = 0.56 * math.sqrt(k)
        result[index] = 38 + r * math.cos(angle), 29 + r * math.sin(angle)
    # Both atlas and decade views share the same coordinates and vocabulary ranking.
    coordinates = np.rint(100 * result).astype(int).ravel().tolist()
    return {"revision": atlas["revision"], "coordinates": coordinates}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    result = layout(args.root)
    output = args.root / "archive" / "mesh-layout.json.gz"
    output.write_bytes(gzip.compress(json.dumps(result, separators=(",", ":")).encode(), mtime=0))
    print(f"{len(result['coordinates']) // 2:,} points, {output.stat().st_size:,} bytes")
