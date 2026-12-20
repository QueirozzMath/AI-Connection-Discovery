# PubMed 2026 decade benchmark

[Reproduction, data release and limitations](../../icml2027/AUDIT.md) · [English](../../icml2027/manuscript.pdf) · [Português](../../icml2027/manuscript_pt.pdf)

## Ranking receipts

The six gzip JSON Lines files are named by the first year of the source decade. The next decade is used for outcomes. Exclude 2010 from fully observed summaries. Each line is one query in original evaluation order. All integer descriptor indices are zero-based positions in the immutable [MeSH dictionary](https://raw.githubusercontent.com/QueirozzMath/AI-Connection-Discovery/17cbcff214f5573add364a525c2f5144264cbfe0/dictionary.json.gz). A repeated descriptor across periods can be an independent query draw but share articles or targets.

| Key | Meaning |
|---|---|
| a, freq | Source descriptor rank and number of PMIDs during the source decade |
| n, positives | Number of eligible targets and number co-indexed next period |
| picks | Policy names mapped to ordered top-ten lists |
| detail | For each shortlisted target, an array with the fields below |

Target arrays store (0) target index, (1) target source-decade PMID count, (2) MiniLM cosine rounded to seven decimals after ranking, (3) number of intermediaries with two or more PMIDs per arm, (4) weighted graph score, (5–7) one-based graph, MiniLM and frequency ranks before any exposure cap, (8) number of PMIDs for this pair in the next period. Only the last field and the query-level positive count require future data.

The rankings are random, lex (character TF–IDF), emb (MiniLM), freq (target frequency), ra (resource allocation), graph (weighted two-hop score), fe (frequency and embedding rank fusion) and ge (graph and embedding rank fusion). A trailing 10 means a maximum of ten uses of each target across the entire source decade. Every policy receives ten slots per query. The baseline tie order is shared. Recompute from the compact data release for scores outside the retained lists.

## Files

| File | Contents |
|---|---|
| periods.csv | Raw counts by source period and policy. hits1, hits5 and hits use 1, 5 and 10 suggestions per query. repeatHits requires two future records. covered counts queries with any hit. supported counts suggestions with an eligible bridge. unique, most and distinctHits describe target exposure, maximum reuse and distinct successful targets. |
| contrasts.csv | Differences between first and second policy and paired bootstrap limits, in proportions. |
| swaps.csv | All feasible equal-rank exchanges by policy and decade. The denominator for original and swapped is twice pairs. Zero pairs means undefined. |
| matched.csv | Same diagnostic restricted to exchanges simultaneously feasible for the graph and MiniLM. |
| ceiling.csv | Eligible pairs and positives retained if both endpoints must be among the 1,200 most frequent source descriptors. Ties use ascending dictionary index. |
| strata.csv | Pooled top-ten hit counts by source frequency. Divide each count by ten times n. Fallback variants replace the list only when all graph scores are zero. |
| examples.json | PMID audit of the two illustrative disagreements. Here IDs are numeric MeSH suffixes, not dictionary ranks. |
| smol.jsonl, qwen.jsonl | Both presentation orders for four vote conditions. Margins are logit A minus logit B. reverse=false puts the graph choice first. tokens counts prompt and both decisions, with the common prefix charged in every arm. |
| choices.csv | Query IDs and the two binary outcomes in the agent subset. A hit can occur for both options or neither. |
| order.csv | Raw hits across 80 presentations and order-adjusted review gains and losses across 40 tasks. |
| agents.csv | Raw counts for order-adjusted decisions by model and stage. Consistency compares raw choices after undoing the reversal. The p column is an exploratory exact two-sided binomial test on gains and losses against names alone. A value of 1 with no discordance is a convention. |

These files contain aggregate bibliographic outcomes, not patient data or validation of hypotheses.
