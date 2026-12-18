# Scientific Knowledge Engine 2.0 — phase 1

This is an **opt-in** engine for official PubMed XML batches. It does not replace the
existing validated 105,051-article data artifacts or retrain the published link-prediction
models. It supports a partial sample and an ordered import of the full annual baseline.
Books/full text are excluded. Abstracts may have copyright restrictions: keep the lake private
unless redistribution is authorized by the corresponding rights holder.

## MacBook Air, 16 GB RAM

Install Docker Desktop and allocate around 4–6 GB to Docker; no GPU or paid API is required.
Use a 2 GB DuckDB buffer limit, 2 threads and a 4 GB container memory limit. DuckDB can spill
supported operators to a temp directory; its buffer limit is not a total RSS cap. Measure RAM
and free SSD space before increasing the import. An external SSD is preferable for a full
baseline, private lake and materialized current catalog. No CSV/JSON of all articles is loaded
into memory or transferred to the browser.

```bash
# From repository root
mkdir -p pipeline/data/knowledge-engine
# optional: export SKE_DATA_DIR=/Volumes/YourSSD/knowledge-engine
docker compose -f compose.knowledge-engine.yml --profile ingest run --rm ingest --sync baseline --max-files 4 --disk-budget-gb 40
# Repeat the SAME command: processed batches are skipped, next 4 are imported.
docker compose -f compose.knowledge-engine.yml --profile ingest run --rm ingest --status
```

For a larger run change `--max-files` (e.g. 34 files may be roughly 1 million records;
actual batch sizes vary). The default always starts from file 1 and skips completed files.
A new NLM edition must go into a fresh root. Only after **all** baseline files are processed:

```bash
docker compose -f compose.knowledge-engine.yml --profile ingest run --rm ingest --sync updates --max-files 10 --disk-budget-gb 100
```

For local Python without Docker:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r pipeline/knowledge_engine/requirements.txt
python -m pipeline.knowledge_engine.ingest --sync baseline --max-files 4 --disk-budget-gb 40
```

The disk budget is a pre-batch guard (512 MiB estimated headroom), not a filesystem quota:
intermediate/WAL/spill writes can exceed it. The guard also requires 2 GiB free disk.
The catalog and Parquet event history duplicate some data intentionally for reproducibility
and efficient queries. Use a sufficiently large SSD, monitor actual growth, and stop safely
between batches. A gap sample is allowed only with explicit `--allow-gaps` and is marked
partial; lower-numbered files cannot be backfilled in that catalog. To build the whole
baseline after sampling, use a **fresh** data root. Never treat a partial sample as full PubMed.

## Serve locally or on an institutional server

DuckDB uses a single writer process. Finish ingestion before starting the read-only API;
stop the API before continuing. A production setup should build the next sealed edition on
a different volume and switch the backend, not let API and writer hold the same database file.
Generate a strong random token locally and set the same value in the server environment
and frontend server's `.env.local`; never commit it.

```bash
export MAP_API_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
docker compose -f compose.knowledge-engine.yml --profile api up --build api
# Separate terminal, with matching MAP_API_TOKEN in the frontend server:
npm ci
npm run dev
```

Set `MAP_API_URL=http://127.0.0.1:8090` and `MAP_API_TOKEN` on the web server.
Optionally set `INVESTIGATION_CORPUS=knowledge-engine` for the experimental investigation
panel. Its retrieval uses only the configured engine, logging the corpus revision; if the
service fails it does not fall back to live PubMed. Original agents/default retrieval remain
unchanged. The current P0 candidate selector still uses its validated legacy snapshots;
the new `/bridges` endpoint is provided for future integration of engine-derived paths.
The map automatically uses the configured map service and bounded dynamic graphs.
Unauthenticated loopback-only native API is also possible via
`python -m pipeline.knowledge_engine.api`. Docker API requires a token.
For remote deployment use HTTPS via a reverse proxy, authentication, request limits and
separate budget controls. Do not expose the raw database, Parquet event lake or personal tokens.

API:
- GET /metadata — coverage, corpus revision, counts, baseline completeness, temporal basis.
- POST /graph {start,end,limit?} — bounded nodes/edges; parallel edgeEvidence counts;
  old layout seeds reused where available, not a new global layout or community partition.
- POST /articles {start,end,meshIds,cursor?} — 20-item keyset pages; all requested IDs are OR.
- POST /overview {start,end} — area membership counts, not unique article counts.
- POST /neighbors {start,end,meshId,limit?} — top neighbors by eligible coindexed articles.
- POST /bridges {a,c,cutoff,limit?} — pre-cutoff A–B–C anchored in ≥2 eligible articles per arm,
  ≥3 distinct PMIDs; generic bridges excluded and popularity penalized. Not causal evidence.
- POST /evidence {terms,cutoff,kind,arm?,limit} — exact MeSH/normalized phrase matching with
  retraction/abstract eligibility and year filter. Shared by text and graph modes. This is a
  lexical+entity baseline, **not embeddings or BM25 yet**; lexical scans need indexing before
  production at full scale. No runtime fallback across corpus revisions.

## Data lifecycle and scientific guarantees

Official NLM listing + per-file MD5 checks, resumable temporary XML download, immutable
ZSTD Parquet events with source hashes and explicit schema, transactionally updated current
DuckDB tables. Re-import with identical checksums is skipped; altered/out-of-order files fail.
Updates replace all previous article metadata/MeSH and subtract old/add new annual graph
counts; deletes remove both articles and aggregate contributions. Raw downloaded XML is
removed only after commit; use --keep-xml to retain it. Catalog imports include the SHA-256
of the exact Parquet file. Run a new edition in a separate root to preserve reproduction.

`node_year` and `pair_year` track both total distinct coindexed PMIDs and the subset with
usable abstract (≥80 normalized characters, dated, not marked retracted/withdrawn). They do
not measure independent studies or verified causal relations. Revisions and MeSH are current
as of imported NLM files, not as of each historical cutoff. Publication-year filters prevent
future-dated articles, not retrospective indexing or LLM training leakage. Records with no
usable publication year are kept but excluded from dated aggregates. API metadata separately
reports all records and dated articles. Do not use abstract availability alone as scientific
quality.

Export a public **derived** atlas without republishing abstracts:
```bash
python -m pipeline.knowledge_engine.export_atlas --out pipeline/data/atlas-exports
```
The export has a revisioned graph, overview, visible-node adjacency and checksummed manifest.
It can be copied to object storage/CDN after review, but this branch does not provision a
cloud service or publish a new Site. Full Leiden clustering, new global coordinates, shards
for all concepts, vector search, PubTator, multi-model benchmarks and whole-PubMed scale
validation remain next phases.

## Tests
```bash
python -m unittest discover -s tests -p test_knowledge_engine.py -v
node --test tests/investigation.test.mjs tests/evidence.test.mjs
npx tsc --noEmit
```
Source: https://pubmed.ncbi.nlm.nih.gov/download/ and https://duckdb.org/docs/stable/guides/performance/oom .
