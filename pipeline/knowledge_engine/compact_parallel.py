"""Compute the atlas in two parallel scans of a PMID-disjoint baseline prefix."""
from concurrent.futures import ThreadPoolExecutor
import ctypes
import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq

LIMIT = 1200


def summarize_partitions(paths, first, last, capacity, library):
    decade_base = first // 10 * 10
    total = 2 + (last - decade_base) // 10
    scan = library.atlas_scan
    ptr = ctypes.c_void_p
    scan.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, *([ptr] * 10)]
    scan.restype = None

    def run(partition, lookup=None):
        shape = (total, capacity) if lookup is None else (total, LIMIT, LIMIT)
        weights = np.zeros(shape, dtype=np.uint32)
        evidence = np.zeros_like(weights)
        examples = np.zeros((*shape, 3), dtype=np.uint64) if lookup is None else None
        summary = np.zeros((total, 4), dtype=np.uint64)
        for path in partition:
            records = pq.ParquetFile(path).read(columns=["pmid", "mesh", "year", "eligible"], use_threads=False)
            for batch in records.to_batches():
                pmids, mesh, year, eligible = batch.columns
                args = (pc.fill_null(year, 0).to_numpy(), mesh.offsets.to_numpy(), mesh.values.to_numpy(),
                        pmids.to_numpy(), eligible.to_numpy(zero_copy_only=False).astype(np.uint8),
                        lookup, weights, evidence, examples, summary)
                scan(batch.num_rows, decade_base, capacity, LIMIT,
                     *[array.ctypes.data if array is not None else None for array in args])
        return weights, evidence, examples, summary

    def combine(pool, lookup=None):
        workers = 4
        groups = [paths[i::workers] for i in range(workers)]
        futures = [pool.submit(run, group, lookup) for group in groups]
        weights, evidence, examples, summary = futures[0].result()
        for future in futures[1:]:
            w, e, ex, s = future.result()
            weights += w
            evidence += e
            summary += s
            if examples is not None:
                candidates = np.concatenate((examples, ex), axis=-1)
                candidates.sort(axis=-1)
                examples[:] = candidates[..., -3:][..., ::-1]
        return weights, evidence, examples, summary

    with ThreadPoolExecutor(max_workers=4) as pool:
        weights, evidence, examples, summary = combine(pool)
        print('Parallel atlas node scan complete', flush=True)
        lookup = np.full((total, capacity), -1, dtype=np.int32)
        nodes = []
        for i, (w,e,ex) in enumerate(zip(weights,evidence,examples)):
            ids = np.flatnonzero(w)
            order = ids[np.lexsort((ids,-w[ids].astype(np.int64)))]
            lookup[i, order[:LIMIT]] = np.arange(len(order[:LIMIT]))
            nodes.append([(int(mid),int(w[mid]),int(e[mid]),[int(value) for value in ex[mid] if value])
                          for mid in order])
        weights, evidence, _, _ = combine(pool, lookup)
        print('Parallel atlas pair scan complete', flush=True)
    scopes = []
    for i, visible in enumerate(nodes):
        terms = np.asarray([mid for mid,*_ in visible[:LIMIT]], dtype=np.uint32)
        x,y = np.nonzero(weights[i])
        a,b = terms[x], terms[y]
        w = weights[i,x,y].astype(np.int64)
        ev = evidence[i,x,y].astype(np.int64)
        top = np.lexsort((b,a,-w,-ev))[:12000]
        edges = [(int(a[j]),int(b[j]),int(w[j]),int(ev[j])) for j in top]
        scopes.append((visible,edges,int(summary[i,0])))
    return scopes
