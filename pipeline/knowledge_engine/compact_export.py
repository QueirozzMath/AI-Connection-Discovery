"""Export a bounded, reproducible map from the compact PubMed baseline."""
from __future__ import annotations

import argparse
from datetime import date
import ctypes
import gzip
import hashlib
import json
from pathlib import Path
import tempfile
import time

import duckdb
import numpy as np
import pyarrow.parquet as pq

from .compact_atlas import output_path, valid_batch
from .compact_parallel import summarize_partitions
from .queries import concept, template, vocabulary
from .scale import atomic_json
from .store import digest, identity


def source_catalog(root, target):
    manifest = json.loads((root / "baseline-manifest.json").read_text())
    if not 1 <= target <= manifest["expectedBatches"]:
        raise ValueError("Invalid baseline prefix")
    files = manifest["files"][:target]
    paths = [output_path(root, name) for name in files]
    if len(paths) != target or not all(valid_batch(path) for path in paths):
        raise ValueError("The complete requested prefix must be verified before export")
    imports = []
    for n, (name, path) in enumerate(zip(files, paths), 1):
        edition, batch = identity(Path(name))
        if batch != n or edition + 2000 != manifest["edition"]:
            raise ValueError("Invalid source sequence")
        header = pq.read_metadata(path)
        imports.append({"file": name, "events": header.num_rows,
                        "sourceSha256": header.metadata[b"source_sha256"].decode(),
                        "sourceMd5": header.metadata[b"source_md5"].decode(),
                        "projectionSha256": digest(path)})
    revision_data = [(manifest["edition"] - 2000, n, "baseline", item["sourceSha256"])
                     for n, item in enumerate(imports, 1)]
    revision = hashlib.sha256(json.dumps(revision_data, separators=(",", ":")).encode()).hexdigest()
    return manifest, paths, imports, revision


def materialize(db, paths):
    db.from_parquet([str(path) for path in paths], file_row_number=True, filename=True).create_view("events")
    source_stats = db.execute("SELECT count(*), count(DISTINCT pmid), count(*) FILTER (WHERE deleted) FROM events").fetchone()
    events, unique, deleted = source_stats
    if events == unique and not deleted:
        db.execute("CREATE TABLE articles AS SELECT pmid,year,eligible,mesh FROM events")
    else:
        db.execute("""CREATE TABLE articles AS SELECT pmid,year,eligible,mesh FROM events
            QUALIFY row_number() OVER (PARTITION BY pmid ORDER BY filename DESC, file_row_number DESC) = 1
            AND NOT deleted""")
    return source_stats


def periods_for(first, last):
    yield first, last
    for decade in range(first // 10 * 10, last + 1, 10):
        period = max(first, decade), min(last, decade + 9)
        if period != (first, last):
            yield period


def mesh_id(n, identifiers):
    return identifiers.get(n, f"D{n:09}" if n >= 66388 else f"D{n:06}")


def save_gzip(path, data):
    payload = gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), compresslevel=6, mtime=0)
    path.write_bytes(payload)
    return len(payload), hashlib.sha256(payload).hexdigest()


def native_nodes(db, params, capacity, library):
    count_nodes = library.count_nodes
    int_array = np.ctypeslib.ndpointer(dtype=np.int32, flags="C_CONTIGUOUS")
    uint_array = np.ctypeslib.ndpointer(dtype=np.uint32, flags="C_CONTIGUOUS")
    bool_array = np.ctypeslib.ndpointer(dtype=np.uint8, flags="C_CONTIGUOUS")
    count_nodes.argtypes = [ctypes.c_int, int_array, uint_array, uint_array, bool_array,
                            ctypes.c_uint32, uint_array, uint_array, uint_array]
    count_nodes.restype = ctypes.c_bool
    weights = np.zeros(capacity, dtype=np.uint32)
    evidence = np.zeros_like(weights)
    examples = np.zeros((capacity, 3), dtype=np.uint32)
    query = "SELECT mesh,pmid,eligible FROM articles WHERE year BETWEEN ? AND ? AND len(mesh) > 0"
    for batch in db.sql(query, params=params).fetch_arrow_reader(100_000):
        mesh, pmids, eligible = batch.columns
        if not count_nodes(len(mesh), mesh.offsets.to_numpy(), mesh.values.to_numpy(), pmids.to_numpy(),
                           eligible.to_numpy(zero_copy_only=False).astype(np.uint8), capacity,
                           weights, evidence, examples):
            raise ValueError("Unknown MeSH ID outside the catalog bounds")
    ids = np.flatnonzero(weights)
    order = ids[np.lexsort((ids, -weights[ids].astype(np.int64)))]
    return [(int(mid), int(weights[mid]), int(evidence[mid]), [int(p) for p in examples[mid] if p])
            for mid in order]


def native_pairs(db, params, terms, library):
    count_pairs = library.count_pairs
    int_array = np.ctypeslib.ndpointer(dtype=np.int32, flags="C_CONTIGUOUS")
    uint_array = np.ctypeslib.ndpointer(dtype=np.uint32, flags="C_CONTIGUOUS")
    bool_array = np.ctypeslib.ndpointer(dtype=np.uint8, flags="C_CONTIGUOUS")
    count_pairs.argtypes = [ctypes.c_int, ctypes.c_int, int_array, uint_array, bool_array,
                             int_array, ctypes.c_uint32, uint_array, uint_array]
    count_pairs.restype = None
    ids = np.asarray(terms, dtype=np.uint32)
    lookup = np.full(max(terms, default=0) + 1, -1, dtype=np.int32)
    lookup[ids] = np.arange(len(ids))
    weights = np.zeros((len(ids), len(ids)), dtype=np.uint32)
    evidence = np.zeros_like(weights)
    query = "SELECT mesh,eligible FROM articles WHERE year BETWEEN ? AND ? AND len(mesh) > 1"
    for batch in db.sql(query, params=params).fetch_arrow_reader(100_000):
        mesh, eligible = batch.columns
        count_pairs(len(mesh), len(ids), mesh.offsets.to_numpy(), mesh.values.to_numpy(),
                    eligible.to_numpy(zero_copy_only=False).astype(np.uint8),
                    lookup, len(lookup), weights, evidence)
    first, second = np.nonzero(weights)
    a, b = ids[first], ids[second]
    w = weights[first, second].astype(np.int64)
    ev = evidence[first, second].astype(np.int64)
    top = np.lexsort((b, a, -w, -ev))[:12000]
    return [(int(a[i]), int(b[i]), int(w[i]), int(ev[i])) for i in top]


def publish_period(db, out, catalog, start, end, categories, positions, descriptors, pair_library, capacity, identifiers, precomputed=None):
    params = [start, end]
    if precomputed is not None:
        rows, edges, records = precomputed
    else:
        records = db.execute("SELECT count(*) FROM articles WHERE year BETWEEN ? AND ?", params).fetchone()[0]
        if pair_library:
            rows = native_nodes(db, params, capacity, pair_library)
        else:
            rows = db.execute("""SELECT mid,count(*) weight,count(*) FILTER (WHERE eligible) evidence, arg_max(pmid,pmid,3) examples
                FROM (SELECT pmid,eligible,unnest(mesh) mid FROM articles WHERE year BETWEEN ? AND ?)
                GROUP BY mid ORDER BY weight DESC,mid""", params).fetchall()
        visible = rows[:1200]
        terms = [row[0] for row in visible]
        if pair_library:
            edges = native_pairs(db, params, terms, pair_library)
        else:
            mask = bytearray(b"0" * (max(terms, default=0) + 1))
            for mid in terms:
                mask[mid] = ord("1")
            edges = db.execute("""WITH matches AS (
                SELECT eligible,list_filter(mesh, mid -> CASE WHEN mid <= ? THEN get_bit(?::BIT, mid::INTEGER) = 1 ELSE false END) mesh
                FROM articles WHERE year BETWEEN ? AND ?
            ), pairs AS (
                SELECT eligible,unnest(flatten(list_transform(range(1,len(mesh)), i ->
                    list_transform(mesh[i+1:], b -> struct_pack(a := mesh[i], b := b))))) pair
                FROM matches WHERE len(mesh) > 1
            )
            SELECT pair.a a,pair.b b,count(*) weight,count(*) FILTER (WHERE eligible) evidence
            FROM pairs GROUP BY a,b ORDER BY evidence DESC,weight DESC,a,b LIMIT 12000""",
            [len(mask)-1, mask.decode(), *params]).fetchall()
    visible = rows[:1200]
    indices = {mid: i for i, (mid, *_) in enumerate(visible)}
    nodes = []
    by_concept = {}
    for mid, pubs, evidence, sample in visible:
        key = mesh_id(mid, identifiers)
        node = concept(key, None, descriptors, positions)
        node.update(pubs=pubs, evidencePubs=evidence, deg=0, growth=0, growthAvailable=False)
        nodes.append(node)
        by_concept[key] = sorted([value >> 16 if precomputed is not None else value for value in sample], reverse=True)
    graph_edges, evidence = [], []
    for a,b,w,ev in edges:
        i,j = indices[a], indices[b]
        if not 0 <= ev <= w <= min(nodes[i]["pubs"], nodes[j]["pubs"]):
            raise ValueError("Invalid pair aggregate")
        nodes[i]["deg"] += 1
        nodes[j]["deg"] += 1
        graph_edges.append([i,j,w])
        evidence.append(ev)
    examples = sorted({pmid for sample in by_concept.values() for pmid in sample})
    if precomputed is not None:
        examples_rows = sorted({(value >> 16, value & 65535) for _,_,_,sample in visible for value in sample})
    else:
        examples_rows = db.execute("""SELECT pmid,year FROM articles
            WHERE pmid IN (SELECT unnest(?::UINTEGER[])) AND year BETWEEN ? AND ?""", [examples, *params]).fetchall()
    if len(examples_rows) != len(examples):
        raise ValueError("Missing example PMID")
    graph_file = f"graph-{start}-{end}.json.gz"
    examples_file = f"articles-{start}-{end}.json.gz"
    size, checksum = save_gzip(out / graph_file, {
        "nodes": nodes, "edges": graph_edges, "edgeEvidence": evidence, "categories": categories, "features": [],
        "model": {"type": "untrained-corpus", "mean": [], "std": [], "coef": [], "intercept": 0},
        "meta": {"source": catalog["source"], "cutoff_year": end, "corpus_max_year": catalog["end"],
                 "n_nodes": len(nodes), "n_edges": len(edges), "n_articles": records, "period_start": start,
                 "period_end": end, "total_concepts": len(rows), "node_limit": 1200, "edge_limit": 12000,
                 "revision": catalog["revision"], "layout": "seed-positions-not-recomputed"},
    })
    save_gzip(out / examples_file, {"revision": catalog["revision"], "start": start, "end": end,
                                  "byConcept": {mid: [str(p) for p in sample] for mid, sample in by_concept.items()},
                                  "articles": {str(p): [y, None] for p, y in examples_rows}})
    return {"examplesFile": examples_file, "exampleRecords": len(examples), "start": start, "end": end,
            "records": records, "nodes": len(nodes), "edges": len(edges), "file": graph_file,
            "bytes": size, "sha256": checksum}


def export(root, out, target, old_reference, pair_library=None):
    start_time = time.monotonic()
    manifest, paths, imports, revision = source_catalog(root, target)
    out.mkdir(parents=True, exist_ok=True)
    categories, positions = template("public/data/graph-2018.json")
    descriptors, _ = vocabulary("public/data/mesh-vocabulary.json.gz")
    identifiers = {int(mid[1:]): mid for mid in descriptors}
    with tempfile.TemporaryDirectory(dir=root) as temp:
        with duckdb.connect(config={"threads": 4, "memory_limit": "8GB", "temp_directory": temp,
                                    "preserve_insertion_order": "false", "max_temp_directory_size": "10GB"}) as db:
            stats = materialize(db, paths)
            n, dated, first, last, eligible, postings, pair_events = db.execute("""
                SELECT count(*),count(year),min(year),max(year),count(*) FILTER (WHERE eligible),
                       sum(array_length(mesh)),
                       sum(array_length(mesh)*(array_length(mesh)-1)//2) FILTER (WHERE year IS NOT NULL)
                FROM articles""").fetchone()
            if target >= 167:
                old_last = imports[:167]
                old_ids = [(manifest["edition"] - 2000, i, "baseline", r["sourceSha256"])
                           for i,r in enumerate(old_last, 1)]
                if hashlib.sha256(json.dumps(old_ids, separators=(",", ":")).encode()).hexdigest() != old_reference["revision"]:
                    raise ValueError("The first 167 batches differ from the audited corpus")
            catalog = dict(start=first, end=last, articles=dated, records=n, evidenceArticles=eligible,
                           revision=revision, source=f"PubMed XML {manifest['edition']} · {target}/{manifest['expectedBatches']}",
                           edition=manifest["edition"], baselineComplete=target==manifest["expectedBatches"],
                           baselineBatches=target, expectedBaselineBatches=manifest["expectedBatches"], updateBatches=0,
                           lastBatch=target, temporalBasis="current-record-publication-year", schemaVersion="1")
            print(json.dumps({"catalog": catalog, "sourceEventCounts": stats}), flush=True)
            capacity = (db.execute("SELECT max(list_max(mesh)) FROM articles").fetchone()[0] or 0) + 1
            periods = []
            shared = None
            if pair_library and hasattr(pair_library, "atlas_scan") and stats == (n, n, 0):
                # The native scan excludes undated PMIDs from period graphs.
                # The catalog still reports the full deduplicated population.
                shared = summarize_partitions(paths, first, last, capacity, pair_library)
                if shared[0][2] != dated:
                    raise ValueError("Native scan did not reconcile with the dated population")
            for index, (a,b) in enumerate(periods_for(first,last)):
                t = time.monotonic()
                precomputed = shared[index] if shared else None
                record = publish_period(db, out, catalog, a, b, categories, positions, descriptors,
                                        pair_library, capacity, identifiers, precomputed)
                periods.append(record)
                print(json.dumps({**record, "seconds": round(time.monotonic()-t, 2)}), flush=True)
            if sum(p["records"] for p in periods[1:]) != dated and len(periods) > 1:
                raise ValueError("Decade totals do not reconcile")
    disk_bytes = sum(path.stat().st_size for path in paths)
    published_bytes = sum((out / name).stat().st_size for p in periods for name in [p["file"],p["examplesFile"]])
    summary = {"asOf": date.today().isoformat(), "meshAssociations": postings,
               "projectionBytes": disk_bytes, "publishedBytes": published_bytes}
    atomic_json(out / "manifest.json", {"schemaVersion": 1, "catalog": catalog, "periods": periods, "audit": summary,
                "mode": "precomputed-bounded-graph",
                "description": "All dated records in the interval contribute; the displayed graph is bounded."})
    audit = {**summary, "manifestSha256": manifest["sha256"], "catalog": catalog,
             "sourceEvents": stats[0], "sourceDistinctPmids": stats[1], "sourceDeletions": stats[2],
             "pairEvents": pair_events,
             "publishedManifestBytes": (out / "manifest.json").stat().st_size,
             "elapsedSeconds": round(time.monotonic() - start_time, 2),
             "periods": periods, "imports": imports}
    atomic_json(out.parent / "atlas-audit.json", audit)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--target-batches", type=int, required=True)
    parser.add_argument("--pair-library", type=Path, help="Path to compiled compact_pairs shared library")
    args = parser.parse_args()
    reference = json.loads(Path("src/lib/research-progress.json").read_text())
    library = ctypes.CDLL(str(args.pair_library.resolve())) if args.pair_library else None
    export(args.root.resolve(), args.out.resolve(), args.target_batches, reference, library)
