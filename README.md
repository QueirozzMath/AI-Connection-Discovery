# PubMed 2026 MeSH decade counts

Aggregate counts from the 1,334-file annual baseline of PubMed 2026, using the current MeSH 2026 descriptors and the recorded publication year. A co-occurrence counts distinct records indexed with both descriptors. The data contain no PMIDs, titles, abstracts, or article text.

Each period has a compact summary under `periods` and a lossless neighborhood index under `rows`. The dictionary assigns zero-based ranks by numeric MeSH ID. Each gzipped shard starts with its source revision and inclusive period, followed by ULEB128 start rank and exclusive end rank. For each successive rank it provides its degree, that many positive neighbor-rank deltas (starting from rank -1), and that many positive co-occurrence counts. Empty buckets are identified in the period summary. A pair appears in the rows of both endpoints for single-shard neighborhood lookup.

See `pipeline/knowledge_engine/decade_atlas.py` in the research branch for generation.
