# Temporal evaluation of first MeSH co-indexing

The benchmark asks whether two descriptors first occur together in a sampled PubMed record during the next four publication years. Its second question is how much of the candidate pool remains when a researcher requires an intermediary outside the highest degree decile.

## Reproduce the results

From the repository root, use Python 3.12 in a virtual environment. The empirical run used NumPy 2.3.5, SciPy 1.17.0 and scikit-learn 1.8.0. The threadpoolctl dependency is installed with scikit-learn.

```bash
python -m pip install numpy==2.3.5 scipy==1.17.0 scikit-learn==1.8.0
python -m unittest discover -s tests -p test_temporal_benchmark.py
OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=2 python pipeline/evaluate_temporal.py
```

The script reads the included compressed corpus and vocabulary and writes [temporal.json](results/temporal.json). The JSON records library versions, SHA-256 input fingerprints, seed, yearly counts, metrics, confidence intervals and calibration diagnostics. CPU execution requires no model download or API key. The corpus comprises 105,051 distinct PMIDs from 1985–2025. The benchmark uses available bibliographic descriptors, including the five records with more than 25 descriptors. Its rolling cohorts use documents up to 2022.

## Cohorts

For each forecast origin, train on the sample at origin minus eight years, calibrate on a second sample at origin minus four years, and evaluate on the origin sample. Outcomes for each sample cover its subsequent four years, with inclusive end years. A previous test origin can later serve as a historical training or calibration origin once its outcomes are observable.

| Test origin | Training outcomes | Calibration outcomes | Test outcomes | Test pairs | Positive |
| --- | --- | --- | --- | ---: | ---: |
| 2006 | 1999–2002 | 2003–2006 | 2007–2010 | 80,000 | 321 |
| 2010 | 2003–2006 | 2007–2010 | 2011–2014 | 80,000 | 240 |
| 2014 | 2007–2010 | 2011–2014 | 2015–2018 | 80,000 | 234 |
| 2018 | 2011–2014 | 2015–2018 | 2019–2022 | 80,000 | 138 |

For each origin, count descriptors present in at least 12 distinct historical PMIDs and form their induced undirected graph. A pair is absent if the descriptors have zero direct co-indexings in the complete historical sample, including single occurrences. It is eligible for evaluation when at least one shared neighbor has two distinct supporting PMIDs on each arm. Two disjoint citations sets then follow from the absence of a historical direct edge. Draw 80,000 distinct unordered eligible pairs uniformly by filtering a seeded random permutation of unordered pair indices. Future records are consulted only to assign the binary outcome. Degrees, growth, node features, normalization and unsupervised embeddings use the current snapshot. Duplicate input PMIDs abort the run.

The 2026 vocabulary enters the broad-category bridge exclusions. MeSH annotation histories and indexing availability dates are unavailable. The publication-year cuts therefore reconstruct chronological co-indexing within this sample. They cannot establish what a researcher could actually search on the cutoff date.

## Comparators

| Method | Implementation |
| --- | --- |
| Neighborhood scores | Common neighbors, Adamic–Adar, resource allocation (RA), Jaccard, log degree product, and weighted cosine of log co-indexing profiles. |
| Supported and specific RA | Sum the inverse full-snapshot degree of each shared neighbor. The first ablation requires two PMIDs per arm. The second also drops neighbors strictly above the 90th percentile, retaining boundary ties. The third additionally drops the listed generic descriptors and primary MeSH categories M, V and Z. Scores of zero represent abstentions. |
| Logistic and boosted trees | Ten numeric predictors of structure, publication frequency and growth. Standardized logistic regression and histogram gradient boosting with 100 iterations, learning rate 0.06, 15 leaves and L2 penalty 1. |
| Graph convolutional network | Two trainable normalized graph convolutions with 16 hidden and 8 output channels. A symmetric endpoint-product and sum decoder receives six cutoff-specific node descriptors. Fit on the training cohort with balanced loss. |
| node2vec | Four length-16 second-order walks per nonisolated node with return parameter 1 and exploration parameter 2. One skip-gram pass, window 2, three negative contexts and 24 dimensions. Score cosine similarity per origin. |
| TransE | Twenty-four coordinates, one co-indexing relation, margin-one L2 ranking loss and five passes over the observed graph in both orientations. Corrupt with unlinked endpoints. Average distances in both directions for pair scoring. This setting tests a translation embedding on a symmetric graph. |
| Enclosing-subgraph GCN | SEAL-inspired one-hop classifier. Keep at most two shared and two exclusive neighbors per endpoint, compute double-radius node labels on the induced subgraph, and train two graph convolutions with masked mean pooling and a symmetric node-label representation. This bounded readout differs from the published DGCNN with SortPooling. |

The specific-RA score isolates one empirical component of the site's exploratory ordering. The full interface also uses document support, research intent, semantic exclusions and candidate search limits. None of the predictors uses a generative model. Applying R-GCN would require a justified choice of relation types; the experimental input here contains undirected co-indexing.

## Metrics and interpretation

The primary ranking metric is non-interpolated average precision (AP), with tied scores grouped. The output also includes AUROC and precision among the first 100 candidates. For the latter only, the seeded random order resolves ties. The positive fraction is the reference precision of uniform random selection. Platt scaling fits one slope and intercept on the immediately preceding calibration period using standardized scores (log odds for probability outputs). Brier score and ten equal-frequency-bin calibration error are measured on the later test set. A constant predictor uses the preceding calibration prevalence.

Paired percentile intervals for AP resample vertices 500 times and weight each evaluated pair by its two endpoints' multiplicities. These intervals reflect shared nodes within a fixed sample. They exclude corpus reacquisition, model retraining and uncertainty about generalizing across institutions or topics. Paired DeLong compares GBM and RA AUROCs with tie handling and computes the case/control covariance from placement values. Its ordinary independent-case assumptions make the vertex-resampled analysis particularly relevant here.

Across the four tests, the specific bridge filter retained 5.92–6.28% of eligible pairs and 41.74–49.28% of future co-indexings. Its AP over the whole cohort fell below ordinary RA at each origin. Conditional prevalence, the size of the retained set and conditional AP are reported together in the JSON. More selective exploration may help researchers concentrate attention, but biological coherence, originality and the quality of generated reports require independent evaluation. No graph metric here is a probability of scientific validity.

The legacy `public/data/metrics-*.json` snapshots use different sampled candidates, variable follow-up to 2025 and another feature pipeline. Their figures belong to the original experiment. The prospective human-agent evaluation and the degree-preserving atypical-recombination null are separate from this bibliographic forecast.

## Methodological sources

- Graph convolution for symmetric normalized adjacency. [Kipf and Welling](https://arxiv.org/abs/1609.02907)
- Second-order random walks for network representations. [Grover and Leskovec](https://doi.org/10.1145/2939672.2939754)
- Learning from induced enclosing subgraphs. [Zhang and Chen](https://arxiv.org/abs/1802.09691)
- Relation translations in embedding space. [Bordes et al.](https://proceedings.neurips.cc/paper_files/paper/2013/hash/1cecc7a77928ca8133fa24680a88d2f9-Abstract.html)
- Precision–recall evaluation under class imbalance. [Saito and Rehmsmeier](https://doi.org/10.1371/journal.pone.0118432)
- Paired AUROC inference. [DeLong et al.](https://pubmed.ncbi.nlm.nih.gov/3203132/)

## Paired title and path experiment

Run from the repository root using the versions above. The experiment is offline and uses the tracked corpus. It writes aggregate results and the ordered PMID lists under research/results. No model key is required.

```bash
OPENBLAS_NUM_THREADS=1 python pipeline/path_trial.py
python pipeline/check_paths.py
python pipeline/bridge_audit.py
```

TS and TA use static and adaptive title retrieval. TM uses title scoring and MeSH feedback. GS and GA use static and adaptive graph retrieval. PS fixes a specific bridge when feasible. The verifier replays every PMID, date, side, distinctness and broad bridge count against raw metadata. It reports results excluding Humans and the paired GA versus TA bootstrap. Strict eligibility uses the same vocabulary policy as evaluate_temporal.py. These are deterministic information retrieval experiments. The agent protocol in research/investigation requires separate generation and human review.

The bilingual paper uses main_en.tex or main_pt.tex with shared paper.tex. The previous English technical draft is preserved as anchored_en.tex.
