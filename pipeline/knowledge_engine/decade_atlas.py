"""Publish lossless period neighborhoods and a small overview from audited PubMed projections."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import ctypes
import gzip
import json
from pathlib import Path

import duckdb
import numpy as np
import pyarrow.parquet as pq

from .compact_export import source_catalog, save_gzip
from .scale import atomic_json

BUCKET_SIZE = 128


def build(root, audit_path, old_manifest, vocabulary, library, incidence, output):
    audit = json.loads(audit_path.read_text())
    manifest = json.loads(old_manifest.read_text())
    catalog = manifest["catalog"]
    _, paths, imports, revision = source_catalog(root, catalog["baselineBatches"])
    if (
        not catalog["baselineComplete"]
        or revision != catalog["revision"]
        or audit["imports"] != imports
        or audit["sourceDistinctPmids"] != audit["sourceEvents"]
        or audit["sourceEvents"] != catalog["records"]
        or audit["sourceDeletions"]
    ):
        raise ValueError("The source data must match the deduplicated, audited baseline")
    with gzip.open(vocabulary, "rt") as file:
        vocab = json.load(file)
    ids = sorted(int(row[0][1:]) for row in vocab["descriptors"])
    size = len(ids)
    if vocab["version"] != catalog["edition"] or size != len(set(ids)):
        raise ValueError("Vocabulary edition mismatch")
    ranks = np.full(ids[-1] + 1, -1, np.int32)
    ranks[ids] = np.arange(size)
    if not incidence.exists():
        db = duckdb.connect(config={"threads": 3, "memory_limit": "3GB"})
        db.execute("""COPY (
            SELECT mesh, ((year // 10) * 10)::INTEGER AS decade
            FROM read_parquet(?) WHERE year IS NOT NULL AND len(mesh) > 0
        ) TO ? (FORMAT PARQUET, COMPRESSION ZSTD, PARTITION_BY (decade))""",
                   [[str(path) for path in paths], str(incidence)])
        db.close()

    native = ctypes.CDLL(str(library.resolve()))
    native.count_mesh_pairs.argtypes = [ctypes.c_int, *([ctypes.c_void_p] * 4),
                                        ctypes.c_int, *([ctypes.c_void_p] * 2)]
    native.count_mesh_pairs.restype = None
    native.write_decade.argtypes = [ctypes.c_uint, ctypes.c_uint, ctypes.c_void_p,
                                    ctypes.c_void_p, ctypes.c_char_p, ctypes.c_char_p]
    native.write_decade.restype = ctypes.c_int
    neighborhoods = output / "rows"
    summaries = output / "periods"
    summaries.mkdir(parents=True, exist_ok=True)
    save_gzip(output / "dictionary.json.gz", {
        "edition": catalog["edition"], "revision": revision,
        "descriptors": sorted(([mid, label] for mid, label, *_ in vocab["descriptors"]),
                              key=lambda item: int(item[0][1:])),
    })

    def export(period):
        start, end = period["start"], period["end"]
        slug = f"{start}-{end}"
        folder = neighborhoods / slug
        folder.mkdir(parents=True, exist_ok=True)
        frequency = np.zeros(size, np.uint32)
        weights = np.zeros(size * (size - 1) // 2, np.uint32)
        for shard in sorted((incidence / f"decade={start // 10 * 10}").glob("*.parquet")):
            for batch in pq.ParquetFile(shard).iter_batches(columns=["mesh"], use_threads=False):
                mesh = batch.column(0)
                offsets, terms = mesh.offsets.to_numpy(), mesh.values.to_numpy()
                # The scratch files have already been partitioned by publication decade.
                dated = np.ones(batch.num_rows, np.int16)
                native.count_mesh_pairs(batch.num_rows, dated.ctypes.data, offsets.ctypes.data,
                                        terms.ctypes.data, ranks.ctypes.data, len(ranks),
                                        weights.ctypes.data, frequency.ctypes.data)
        if frequency.max() > period["records"]:
            raise ValueError(f"Frequency outside period {slug}")
        header = f"MESH1:{revision}:{slug}:".encode()
        if not native.write_decade(size, BUCKET_SIZE, weights.ctypes.data, frequency.ctypes.data,
                                   str(folder).encode(), header):
            raise ValueError(f"Failed to export {slug}")
        pairs = {}
        nodes = []
        table = folder / "summary.tsv"
        for line in table.read_text().splitlines():
            rank, pubs, degree, *best = map(int, line.split("\t"))
            if pubs:
                nodes.append([rank, pubs, degree])
            for b, weight in zip(best[::2], best[1::2]):
                pairs[tuple(sorted((rank, b)))] = weight
        table.unlink()
        files = list(folder.glob("*.bin.gz"))
        payload = {
            "revision": revision, "start": start, "end": end, "records": period["records"],
            "nodes": nodes, "edges": [[a, b, w] for (a, b), w in sorted(pairs.items())],
            "edgeCount": sum(n[2] for n in nodes) // 2,
            "buckets": sorted(int(file.name.split(".")[0]) for file in files),
        }
        bytes_, checksum = save_gzip(summaries / f"{slug}.json.gz", payload)
        meta = {"start": start, "end": end, "records": period["records"], "nodes": len(nodes),
                "edges": payload["edgeCount"], "previewEdges": len(pairs), "bytes": bytes_,
                "sha256": checksum, "rowBytes": sum(f.stat().st_size for f in files)}
        print(json.dumps(meta), flush=True)
        return meta

    with ThreadPoolExecutor(max_workers=3) as pool:
        periods = list(pool.map(export, manifest["periods"][1:]))
    atomic_json(output / "manifest.json", {
        "revision": revision, "edition": catalog["edition"], "bucketSize": BUCKET_SIZE,
        "descriptorCount": size, "periods": periods,
    })


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for arg in ("root", "audit", "archive", "vocabulary", "library", "incidence", "output"):
        cli.add_argument(arg, type=Path)
    args = cli.parse_args()
    build(args.root, args.audit, args.archive, args.vocabulary, args.library, args.incidence, args.output)
