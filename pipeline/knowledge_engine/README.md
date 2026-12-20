# Scientific Knowledge Engine 2.0 — phase 1

This is an **opt-in** engine for official PubMed XML batches. It does not replace the
existing validated 105,051-article data artifacts or retrain the published link-prediction
models. It supports a partial sample and an ordered import of the full annual baseline.
The optional indexed retrieval layer is described in [Indexed search (phase 2)](#indexed-search-phase-2).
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
  lexical+entity scan baseline remains available for controlled comparisons. With a sealed
  search index, indexed lexical or hybrid modes apply strict term/MeSH gates. No runtime
  fallback across corpus revisions. See profiles below.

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
for all concepts, biomedical neural encoders, PubTator, multi-model benchmarks and whole-PubMed scale
validation remain next phases.

## Tests
```bash
python -m unittest discover -s tests -p test_knowledge_engine.py -v
node --test tests/investigation.test.mjs tests/evidence.test.mjs
npx tsc --noEmit
```
Source: https://pubmed.ncbi.nlm.nih.gov/download/ and https://duckdb.org/docs/stable/guides/performance/oom .


## Indexed search (phase 2)

The index is derived, private and revision-pinned. It contains a contentless SQLite FTS5
index of titles/abstracts, separate MeSH PMID postings (only for anchored evidence),
a text-only latent semantic model, and int8 memory-mapped vectors. Parquet and DuckDB
remain the authoritative stores; SQLite does not retain another copy of abstracts.
No API key, downloaded neural model, GPU or vector database is required.

**Text retrieval:** FTS5 BM25 ranks matching text using document statistics; title receives
weight 2, abstract weight 1. The independent text-only `/search` route never uses MeSH
postings for candidate generation or ranking. English-oriented tokenization and stop words
work best with English queries.

**Semantic retrieval:** a fixed 65,536-bin unigram hashing vectorizer, sublinear TF-IDF,
20,000 eligible training documents selected by deterministic PMID hash (seed 73), then
randomized truncated SVD (64 dimensions, 3 iterations). A document/query is projected by
`z = normalize(tfidf(x) V^T)`. Unit vectors are quantized to signed int8; cosine similarity
is computed with renormalization, scanning chunks of at most 8,192 rows. No HNSW index
is required at this scale. This is LSA, a lightweight distributional semantic baseline,
not a transformer or a scientific reasoning model. Hash collisions, low rank, language
and training-sample limitations may reduce relevance. Hybrid uses reciprocal rank fusion
(RRF; k=60) over up to 100 candidates per ranker. The anchored endpoint first applies AND/OR
phrase-or-MeSH gates plus counter-evidence terms as appropriate, then reranks the bounded
candidate pool. Semantic similarity cannot introduce an unanchored paper into evidence.

**Temporal isolation:** build a distinct index for each cutoff needed for a benchmark.
Only eligible publications at or before that year enter FTS document statistics, LSA
training or vector rows. A current-year index is never used for an earlier cutoff.
Current MeSH tagging/record revisions and external model pretraining may still be
retrospective: this does not establish that the evidence was accessible historically.

### MacBook Air (16 GB): controlled build

Install Docker Desktop. Stop the read API and finish ingestion first. Increase the disk
budget only after checking SSD space. The container remains limited to 4 GiB, with
2 CPUs by default. The index task uses a 1 GB DuckDB buffer limit, 64 MiB SQLite page cache,
4,096-document chunks, DuckDB queries limited to 32,768 eligible PMID windows, a 4 GB temporary-spill limit (`SKE_INDEX_TEMP_LIMIT`) and memory-mapped vectors; these are not absolute total RSS caps.
For lighter foreground use, set `SKE_CPU_LIMIT=1 SKE_THREADS=1`. Run only one heavy task at a
time, preferably plugged in. Docker Desktop's own VM has overhead. Docker remains optional.

```bash
# Rebuild all images after updating from phase 1 (new indexed-search dependencies):
docker compose -f compose.knowledge-engine.yml --profile ingest --profile index --profile api build

# Existing root from a full contiguous import: continue from its next missing batch.
# A partial late-batch sample must keep its start-batch and explicit allow-gaps settings.
docker compose -f compose.knowledge-engine.yml --profile ingest run --rm ingest --sync baseline --max-files 4 --disk-budget-gb 15

# Build or resume the exact catalog+cutoff. For smaller sessions stop after 10 chunks:
SKE_CPU_LIMIT=1 SKE_THREADS=1 docker compose -f compose.knowledge-engine.yml --profile index run --rm index --disk-budget-gb 15 --max-batches 10
# Finish when the computer is idle:
docker compose -f compose.knowledge-engine.yml --profile index run --rm index --disk-budget-gb 15
# Optional historical benchmark index (separate disk footprint):
docker compose -f compose.knowledge-engine.yml --profile index run --rm index --cutoff 2018 --disk-budget-gb 15
```

If a catalog changes after a new import, seal a new index for its new revision. Old
indexes remain on disk for reproducibility; the API cannot accidentally serve them.
An interrupted build stages files under `search/<revision>/<cutoff>.building`, committing
each chunk's PMID and vector offsets with SQLite progress; repeat the same build config.
The final directory is published atomically after all counts and file hashes are written.
Only the sorted PMID boundaries (8 bytes/ID) are retained for all documents; title/abstract
aggregation and encoding are bounded by the query window and chunk, respectively.
Do not rename staging directories or change dimensions/sample size on resume. Before
removing old revision directories, check backups and whether an experiment needs them.

Native equivalent (macOS/Linux Python 3.12 with dependencies installed and SQLite FTS5):
```bash
SKE_MEMORY=1GB SKE_THREADS=2 OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=2 \
  python -m pipeline.knowledge_engine.search_index --disk-budget-gb 15
```

### API and frontend

- GET `/search-index`: sealed index status for the latest catalog year.
- POST `/search`: `{query,cutoff,mode:'lexical'|'semantic'|'hybrid',limit}`. Independent text-only
  ranked candidates; their relevance is not verified evidence.
- POST `/evidence`: same agent inputs as phase 1, optional `retrieval:'scan'|'lexical'|'hybrid'|'auto'`.
  `auto` uses the sealed matching index (lexical BM25; the initial relevance proxy favored BM25) or explicitly logs a scan when no matching
  cutoff exists. Explicit indexed modes fail with 503 rather than fall back. A corrupt
  sealed index is an error, not missing evidence. The returned retrieval profile pins
  model/index hashes and cutoff; the agent checks revision and profile across stages.

Run the API as before. Set `INVESTIGATION_CORPUS=knowledge-engine` and choose
`INVESTIGATION_RETRIEVAL` on the frontend server; use the same setting for text and graph
modes in comparisons. The new **Busca indexada** tab under Articles searches the current
sealed index and offers the three retrieval modes (BM25 selected by default). The original graph and live PubMed tabs
are preserved. The service is not deployed publicly by this branch.

### Validation

```bash
python -m unittest discover -s tests -p test_search_index.py -v
python -m pipeline.knowledge_engine.validate_search --root pipeline/data/knowledge-engine --out /tmp/search-audit.json
python -m pipeline.knowledge_engine.validate_search_http --root pipeline/data/knowledge-engine --audit /tmp/search-audit.json
```

The benchmark uses fixed scientific queries, comparing text-only BM25, LSA, and RRF
with MeSH coindexing as an incomplete relevance proxy (P@20 and nDCG@20). It checks
strict evidence gates and latency against the previous scan. It does not assess scientific
novelty or truth; no claim of improved hypotheses follows solely from this experiment.

References: https://www.sqlite.org/fts5.html ; https://scikit-learn.org/stable/modules/decomposition.html#latent-semantic-analysis-lsa .

## Phase 3: corpus-guided discovery

POST /concepts searches eligible descriptors. POST /discover accepts a (MeSH ID),
optional c, cutoff, revision, maxHops (2–4), novelOnly, limit; returns bounded
coindexing paths, support PMIDs and structural scores, not validated mechanisms.
POST /validate-plan accepts an ordered path of 3–5 MeSH IDs, cutoff, revision,
novelOnly; mismatched revisions return HTTP 409. POST /index-status with cutoff
checks the requested historical index. POST /evidence accepts scope=text for
title/abstract-only phrase retrieval without MeSH expansion; scope=mesh preserves
previous MeSH-or-text behavior. Both agents use identical scope and ranking for
controlled comparisons. The UI defaults to lexical/text; explicitly build historical
indices. See [validation](../../research/knowledge-engine/discovery-validation-notes.md)
and [roadmap](../../research/ROADMAP.md).

## Phase 4 — contiguous annual baseline scaling (5M → 10M → complete)

**Do not point this workflow at the previous late-batch million-record sample.**
Use a new dedicated persistent data root. The scale controller rejects gaps, mixed
editions, changed source manifests and existing daily updates. It selects the
next numbered batch from committed DuckDB imports. The same command can resume
after interruption: it does not count partially downloaded or uncommitted files.
Whole verified batches are imported; the count may exceed the goal slightly
(5M at 30k records/batch is normally 167 batches / 5.01M, not a fixed assumption).
The first baseline files include old publications; use the existing recent
sample separately for the ongoing scientific experiment.

MacBook Air 16 GB, from the repository. Use a local directory with sufficient
free space, or an external SSD mounted at a real path under /Volumes. Stop only
the API using that same volume while ingesting/indexing. The script uses one
container task at a time and 1 CPU/thread by default.

```bash
# Replace this with your real local/external SSD path.
bash tools/knowledge-engine/grow-milestone.sh "$HOME/AI-Connection-Discovery-data/full-2026" 5000000 2026

# Same directory, after a successful 5M audit:
bash tools/knowledge-engine/grow-milestone.sh "$HOME/AI-Connection-Discovery-data/full-2026" 10000000 2026

# Complete baseline (only after measured capacity, on SSD/server):
SKE_DISK_BUDGET_GIB=300 bash tools/knowledge-engine/grow-milestone.sh /Volumes/YourSSD/full-2026 full 2026
```

The 300 GiB example is a configurable budget, NOT an estimate or guaranteed
sufficient capacity. Check SSD free space, existing revisions, raw XML and
temporary spill needs. Use SKE_SESSION_FILES=8 SKE_SESSION_MINUTES=20 for
short foreground sessions, SKE_FREE_RESERVE_GIB=15 and SKE_BATCH_HEADROOM_GIB=3
to keep disk margin. SKE_CPU_LIMIT=2 SKE_THREADS=2 SKE_PREFETCH=1 is optional,
prefer when not using the laptop interactively. On a provisioned server, optional
SKE_STAGE_WORKERS=2–4 performs concurrent verified XML-to-Parquet staging, while
only the parent commits ordered DuckDB batches. Do not combine with prefetch;
the staged files are outside the catalog until committed. Not the Mac default. Defaults: 1 GB DuckDB buffer
limit, 2 GB ingestion spill cap, 4 GiB container; Docker Desktop overhead is
additional. The disk guard is checked between batches and before conversion;
it is a conservative threshold, not an OS quota. Use one writer per volume.

The wrapper only builds an index when the record-count goal is reached. If
interrupted or the session/disk guard stops it earlier, status is explicit,
the wrapper exits 3 and the identical command resumes. Old derived indexes
remain version-pinned and are not silently pruned or served for a new revision.
The script preserves the old recent dataset by requiring a dedicated root.

The Python controller can also run without Docker:
```bash
SKE_MEMORY=1GB SKE_THREADS=1 SKE_TEMP_LIMIT=2GB python -m pipeline.knowledge_engine.scale \
  --root /path/to/new/full-2026 --edition 2026 --target-records 5000000 \
  --max-files 8 --max-minutes 20 --disk-budget-gib 40 --free-reserve-gib 8 --batch-headroom-gib 3
python -m pipeline.knowledge_engine.scale --root /path/to/new/full-2026 --status
# Only on the desired frozen revision:
python -m pipeline.knowledge_engine.search_index --root /path/to/new/full-2026 --disk-budget-gb 40
python -m pipeline.knowledge_engine.scale_gate --root /path/to/new/full-2026 --target-records 5000000 --strict
```

The controller pins the NLM manifest, stores restart/status JSON in the data
root, logs batch elapsed stages and measured disk/RSS. SHA-256 hashes and
official MD5 provenance are verified from the ledger; the scalable gate checks
unique PMIDs, MeSH posting integrity, annual node/pair aggregate totals and the
sealed revision-specific index. Gate success requires meeting the requested
goal AND a valid index. It validates aggregate totals, not every individual pair
independently. The complete baseline still needs official daily updates afterward.
See [scientific and scaling roadmap](../../research/ROADMAP.md).

### Compact MeSH atlas

Use the compact path to expand the atlas on a small disk. It keeps the PMID,
publication year, eligibility flag, MeSH descriptor IDs, and deletion marker.
Each shard records its official source MD5 and SHA-256. Raw XML is removed after
projection. Book records and daily updates are outside this run. The window
follows the publication year recorded in the annual edition.

From the repository root, with the knowledge-engine Python dependencies and
`lxml` installed, run:

```sh
python -m pipeline.knowledge_engine.compact_atlas \
  --root ../atlas-2026 --edition 2026 --target-batches 1334
python -m pipeline.knowledge_engine.compact_export \
  --root ../atlas-2026 --target-batches 1334 --out ../atlas-export/archive
```

An interrupted ingest can use the same command to resume from the existing
verified shards. The exporter requires the requested contiguous prefix, checks
that its first 167 official sources match the 5.01-million revision, and uses
the latest event when a PMID occurs multiple times. It exports exact node and
pair counts for the displayed concepts, with up to 1,200 nodes and 12,000 edges
per period and up to three example PMIDs per visible concept. The audit records
the edition, checksums, unique PMID count, time coverage and storage measurements.

For a large baseline, compile the native helpers and pass the resulting
executables to the same commands. The Python paths remain available for smaller
runs and cross-checks.

```sh
c++ -O3 -std=c++17 pipeline/knowledge_engine/compact_xml.cpp -lexpat -lz -o ../compact-xml
c++ -O3 -shared -fPIC pipeline/knowledge_engine/compact_pairs.cpp -o ../compact-pairs.so
# On Linux, optionally add -DCOMPACT_LIBDEFLATE and -ldeflate for canonical NLM XML.
# Add --native-parser ../compact-xml to compact_atlas.
# Add --pair-library ../compact-pairs.so to compact_export.
```

Publish the archive files and their manifest together. The compact atlas retains
no titles or abstracts. Follow its example PMID links to read source records,
or use the separate live PubMed mode. The compact projection does not rebuild
the existing BM25, LSA, or hybrid indices.

### MeSH neighborhoods

The neighborhood explorer uses the 2026 vocabulary already packaged with the
map. From the verified annual Parquet projection, it counts dated PMIDs shared
by each pair of current descriptors. Each descriptor exports its PMID count,
total degree, and up to 24 neighbors sorted by co-occurrence count. Descriptors
with no dated PMIDs have a zero row. These counts use the full annual period.
The exported payload contains neither abstracts nor per-article postings.

From the repository root:

```sh
c++ -O3 -std=c++17 -shared -fPIC pipeline/knowledge_engine/mesh_neighborhoods.cpp -o ../mesh-neighborhoods.so
python -m pipeline.knowledge_engine.mesh_neighborhoods \
  --root ../atlas-2026 \
  --audit research/knowledge-engine/atlas-2026-100-percent.json \
  --vocabulary public/data/mesh-vocabulary.json.gz \
  --library ../mesh-neighborhoods.so \
  --output ../mesh-export/mesh-neighborhoods
```

The temporary upper-triangular count array uses about 1.8 GiB of RAM. Publish
the compressed shards under `public/data/mesh-neighborhoods` and keep their
manifest tied to the annual atlas revision. The client downloads the existing
vocabulary on entry and fetches just one shard when a descriptor is selected.
The neighborhood audit records shard checksums and the comparisons with the
overview and with independent PMID-level queries.

### Annual overview with the full MeSH vocabulary

The annual 2D and 3D overview includes every current descriptor. It reuses
the original annual atlas edges and adds one connection per descriptor from
the audited neighborhood files, using cosine-normalized shared PMID counts
to reduce preference for very frequent terms. Each displayed edge retains its
exact co-occurrence count. Descriptors without dated evidence remain in the
graph with zero weight and no edges. Decade maps retain their existing scope.

```sh
python -m pipeline.knowledge_engine.mesh_overview \
  --atlas ../atlas-export/archive \
  --neighborhoods ../mesh-export/mesh-neighborhoods \
  --vocabulary public/data/mesh-vocabulary.json.gz \
  --output ../overview-export/mesh-overview.json.gz
```

Publish the compressed overview under `public/data/archive` and keep its audit with the versioned build metadata.
The web map uses the existing vocabulary for human-readable labels, aliases,
and category layout. The graph data adds no article text.

### Exact decade neighborhoods

The decade exporter validates the same deduplicated baseline and partitions a
scratch projection by publication decade. It counts all pairs of current
MeSH descriptors per dated article. Each render summary contains all observed
descriptors, their exact degree, and up to three strongest cosine links per
descriptor. Lossless row shards preserve every positive pair count. The agent
selects bridges from the intersection of two complete neighborhoods.

```sh
c++ -O3 -std=c++17 -shared -fPIC pipeline/knowledge_engine/decade_pairs.cpp \
  pipeline/knowledge_engine/mesh_neighborhoods.cpp -lz -o ../decade-pairs.so
python -m pipeline.knowledge_engine.decade_atlas \
  ../atlas-2026 research/knowledge-engine/atlas-2026-100-percent.json \
  ../atlas-export/archive/manifest.json public/data/mesh-vocabulary.json.gz \
  ../decade-pairs.so ../decade-incidence ../decade-release
```

Use a fresh scratch directory (`../decade-incidence`) for each baseline. The
index stores aggregate counts and descriptor ranks. It contains neither PMIDs
nor article text. The data branch is pinned by commit in the site's manifest.
