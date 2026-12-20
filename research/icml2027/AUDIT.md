# Atlas experiment and manuscript audit

The active paper is the bilingual PubMed 2026 study. The historic pilot is discussed separately. Files such as `agents.tex`, `exploration.tex`, `appendix_en.tex`, `results_all.csv` and `make_results.py` belong to the previous pilot and are not part of the new build. All files required by Overleaf are packaged separately. The [ICML 2027 style](https://icml.cc/media/icml-2027/styles/icml2027.zip) is version 2 of December 2, 2026. See the [call](https://icml.cc/Conferences/2027/CallForPapers) and [author AI disclosure rules](https://icml.cc/Conferences/2027/UseOfGenerativeAIByAuthors).

## Scope

The English and Portuguese preprints carry the authors, affiliations and correspondence supplied by the project owner. The English review PDF hides identifying information using the official style. The source includes author names and must not be sent as anonymous supplementary material. There has been no submission or human scientific review. Do not describe the experimental agents as validating scientific hypotheses. They predict first co-indexing by choosing between two recommendations. They see neither raw evidence nor arbitrary graph paths. The application's production evidence retrieval is a separate workflow.

## Reproduction

Start from the research branch root. The [original model instructions](../LOCAL_TRIALS.md) give the exact four download URLs. Use Python 3.12, the versions in [local-requirements.txt](../local-requirements.txt), a C++ compiler with OpenMP, and Matplotlib for the plots. Model weights stay outside Git.

```sh
python -m pip install -r research/local-requirements.txt matplotlib
sha256sum -c research/local-models.sha256
git clone --single-branch --branch data/pubmed-2026-cooccurrences https://github.com/QueirozzMath/AI-Connection-Discovery.git ../decade-release
git -C ../decade-release checkout --detach 17cbcff214f5573add364a525c2f5144264cbfe0
g++ -O3 -fPIC -shared -fopenmp pipeline/atlas_score.cpp -o ../atlas_score.so
export OMP_NUM_THREADS=3 OPENBLAS_NUM_THREADS=2
python pipeline/test_atlas_trial.py
python pipeline/atlas_trial.py
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
python pipeline/atlas_swap.py
python pipeline/atlas_check.py
python pipeline/atlas_strata.py
python pipeline/atlas_agents.py smol
python pipeline/atlas_agents.py qwen
python pipeline/atlas_report.py
python pipeline/atlas_order.py
python research/icml2027/atlas_figures.py
python research/icml2027/build_atlas.py
```

The first run writes a 384-dimensional NumPy cache to `../mesh-emb.npy`. Start with an empty cache when changing hardware or encoder. Reference cache SHA-256 is `a2b8da095ed47f21e499e2823f8cd588bf9eb8a60eb3f649f116cd9ea21dccb7`. Hardware can affect nearly tied logits and embeddings. The raw projection is unnecessary for replaying rankings, decisions or aggregate metrics. To reconstruct the two PMID examples independently, use the audited Parquet batches under `../atlas-2026/batches`, install DuckDB 1.4.4 and run `python pipeline/atlas_examples.py`. See [baseline audit](../knowledge-engine/atlas-2026-100-percent.json). The compact public counts contain no abstracts or titles.

To inspect the stored results without recomputing models, use `python pipeline/atlas_report.py`, `python pipeline/atlas_strata.py` and the two figure/build commands. The build requires latexmk, pdfLaTeX and BibTeX. The English, Portuguese and anonymous PDFs are each compiled in a clean staging directory from the same source list used for Overleaf.

## Interpretation and limitations

Each policy gets the same 10 slots for each of 1,024 uniformly sampled queries per origin. All candidates from every active descriptor are considered after the historical non-link filter. The comparison matches the number of reviewed suggestions, not preprocessing cost, training data or FLOPs. The shared absence filter uses historical co-indexing even in the non-graph arms. Label embeddings use an English general-purpose model. This is not a full-text retrieval experiment.

The five fully observed transitions begin in the 1960s through the 2000s. In the separate 2010s transition the target is an incomplete baseline interval. Cumulative prior exclusions use all available decades. Co-indexing is evaluated retrospectively with current terminology and publication dates. The current model weights and vocabulary may contain later information. Inference uses no future labels. There was no preregistration. The swap analysis, matched swaps, cap, 1,200-descriptor diagnostic and sparse-query alternatives are exploratory controls. No independent replication or blinded review of scientific usefulness was conducted.

The two models run locally with a fixed order-balanced forced choice. The pilot size of eight disagreements per source decade reflects CPU capacity. The raw first-token margin is stored for the initial decision and same-model review. The latter is not an independent scientific reviewer. The paired bootstrap holds ranked lists fixed. In particular, it does not estimate variability due to changing the order of the sequential exposure cap.

## Sources

The source edition has revision `8e417b1a6c4d9250e38edc0fb487cbcca2edde5137aec43ba960b8e36c50a267`. Aggregate results and decision logs are in [results/atlas](../results/atlas). Data use is subject to the [NLM terms](https://www.nlm.nih.gov/databases/download/terms_and_conditions_pubmed.html). All model outputs in this experiment are restricted to candidate choices. Repeated records, assigned headings and subsequent indexing changes can affect counts. Each distinct PMID is counted once per pair and period.
