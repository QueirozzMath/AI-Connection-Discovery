"""Export small, exact MeSH neighborhoods for a verified annual PubMed atlas."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import ctypes
import gzip
import json
from pathlib import Path
import shutil

import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq

from .compact_export import source_catalog, save_gzip
from .scale import atomic_json
from .store import digest

LIMIT = 24
BUCKET_SIZE = 256
WORKERS = 4


def export(root: Path, audit_path: Path, vocabulary: Path, library: Path, output: Path):
    audit = json.loads(audit_path.read_text())
    catalog = audit["catalog"]
    if not catalog["baselineComplete"] or catalog["lastBatch"] != catalog["expectedBaselineBatches"]:
        raise ValueError("A complete audited annual baseline is required")
    manifest, shards, source_imports, revision = source_catalog(root, catalog["baselineBatches"])
    if (revision != catalog["revision"] or source_imports != audit["imports"]
        or audit["sourceEvents"] != catalog["records"]
        or audit["sourceDistinctPmids"] != catalog["records"] or audit["sourceDeletions"]):
        raise ValueError("Projections must match the deduplicated, deletion-free audit")
    with gzip.open(vocabulary, "rt") as file:
        vocab = json.load(file)
    ids = sorted(int(item[0][1:]) for item in vocab["descriptors"])
    size = len(ids)
    if vocab["version"] != manifest["edition"] or size != vocab["descriptor_count"] or len(set(ids)) != size:
        raise ValueError("Vocabulary edition or descriptor IDs do not match")
    ranks = np.full(ids[-1] + 1, -1, np.int32)
    ranks[ids] = np.arange(size)
    weights = np.zeros(size * (size - 1) // 2, np.uint32)

    native = ctypes.CDLL(str(library))
    native.count_mesh_pairs.argtypes = [ctypes.c_int, *([ctypes.c_void_p] * 4),
                                        ctypes.c_int, *([ctypes.c_void_p] * 2)]
    native.count_mesh_pairs.restype = None
    native.top_mesh_pairs.argtypes = [*([ctypes.c_int] * 4), *([ctypes.c_void_p] * 4)]
    native.top_mesh_pairs.restype = None

    def count(partition):
        frequencies = np.zeros(size, np.uint32)
        dated_count = 0
        for index, path in enumerate(partition, 1):
            records = pq.ParquetFile(path).read(columns=["mesh", "year"], use_threads=False)
            for batch in records.to_batches():
                mesh, year = batch.columns
                dated_count += len(year) - year.null_count
                year = pc.fill_null(year, 0).to_numpy()
                offsets, terms = mesh.offsets.to_numpy(), mesh.values.to_numpy()
                native.count_mesh_pairs(batch.num_rows, year.ctypes.data, offsets.ctypes.data,
                                        terms.ctypes.data, ranks.ctypes.data, len(ranks),
                                        weights.ctypes.data, frequencies.ctypes.data)
            if index % 80 == 0:
                print(f"Counted {index}/{len(partition)} files in partition ending at {partition[-1].name}", flush=True)
        return dated_count, frequencies

    degree = np.zeros(size, np.uint32)
    neighbor_ids = np.zeros((size, LIMIT), np.uint32)
    counts = np.zeros_like(neighbor_ids)
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        partitions = list(pool.map(count, [shards[i::WORKERS] for i in range(WORKERS)]))
        if sum(dated for dated, _ in partitions) != catalog["articles"]:
            raise ValueError("Dated PMIDs differ from the atlas audit")
        frequencies = sum(freq for _, freq in partitions)
        print("Pair counts complete", flush=True)
        tasks = [pool.submit(native.top_mesh_pairs, i * size // WORKERS, (i + 1) * size // WORKERS,
                             size, LIMIT, weights.ctypes.data, degree.ctypes.data,
                             neighbor_ids.ctypes.data, counts.ctypes.data) for i in range(WORKERS)]
        for task in tasks:
            task.result()
    del weights

    grouped = {}
    for i, mid in enumerate(ids):
        pairs = [[ids[j], int(n)] for j, n in zip(neighbor_ids[i], counts[i]) if n > 0]
        if len(pairs) != min(int(degree[i]), LIMIT):
            raise ValueError("Incorrect neighborhood size")
        if any(n > min(frequencies[i], frequencies[ranks[j]]) for j, n in pairs):
            raise ValueError("Edge count exceeds descriptor count")
        # Keep a row for every current descriptor including descriptors absent from the baseline.
        grouped.setdefault(mid // BUCKET_SIZE, {})[str(mid)] = [int(frequencies[i]), int(degree[i]), pairs]

    output.mkdir(parents=True, exist_ok=False)
    try:
        files = {}
        for bucket, rows in grouped.items():
            name = f"{bucket}.json.gz"
            n, sha = save_gzip(output / name, {"revision": revision, "bucket": bucket, "rows": rows})
            files[name] = {"bytes": n, "sha256": sha}
        info = {
            "edition": manifest["edition"], "revision": revision, "descriptorCount": size,
            "vocabularySha256": digest(vocabulary), "limit": LIMIT, "bucketSize": BUCKET_SIZE,
            "datedRecords": catalog["articles"], "descriptorsWithRecords": int(np.count_nonzero(frequencies)),
            "nonzeroPairs": int(degree.sum()) // 2, "exportedDirectedEdges": int(np.count_nonzero(counts)),
            "shards": len(files), "shardBytes": sum(item["bytes"] for item in files.values()),
        }
        atomic_json(output / "manifest.json", info)
        atomic_json(output.parent / "mesh-neighborhood-audit.json", {**info, "files": files})
    except BaseException:
        shutil.rmtree(output)
        raise
    print(json.dumps(info), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ("root", "audit", "vocabulary", "library", "output"):
        parser.add_argument(f"--{option}", type=Path, required=True)
    args = parser.parse_args()
    export(args.root, args.audit, args.vocabulary, args.library.resolve(), args.output)
