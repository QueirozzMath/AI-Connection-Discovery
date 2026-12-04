# Manuscript audit — 4 December 2026

This is an English research draft for author review. It has not been submitted. Its implemented software and retrospective bibliographic experiment are separated from proposed scientific validation. No claim of superior hypothesis quality, biological discovery, or conference acceptance is made.

## Integration files

Replace `research/icml2027/main_en.tex`, `appendix_en.tex`, `references.bib`, `preamble.tex`, and `manuscript.pdf`. Add `figures/bridge_tradeoff.pdf`, its PNG preview, `make_results.py`, `results_all.csv`, and this audit. The unchanged ICML style, bibliography and algorithm files are included in the source archive for a standalone build. Do not integrate temporary logs or review images. The previous Portuguese source is not an updated translation.

## Corrections

- Replaced the obsolete statement that main and the website were unchanged. Described the browser flow, optional NeuriCo file handoff, direct PDF export, offline ZSTD/Parquet conversion, and pending persistent hosted corpus separately.
- Preserved the generalized A–B–C formulation, intermediate targets, explicit missing links, degree-preserving null and diverse-portfolio proposal. Their scientific usefulness remains to be evaluated.
- Distinguished the experimental five-provider-call interface from the web application's one structured generation call. Mock orchestration tests establish software contracts. A successful live free-provider end-to-end run and a scientific quality study have not been established.
- Added the four-origin fixed-horizon experiment to the main text. Included all 15 methods' AP, AUROC and P@100 in the appendix, GBM calibration and paired uncertainty, selection coverage and archived diagnostics. `results_all.csv` also preserves every method's calibration metrics from the benchmark JSON.
- Reported the negative trade-off honestly. The specific-bridge filter retains 5.92–6.28% of candidate pairs and 41.74–49.28% of future links, while decreasing full-cohort AP at every origin. Enrichment in the selected set is not a full-cohort ranking gain.
- Explained that the paired GBM-minus-RA AP intervals include zero, without claiming equivalence. Platt scaling improves GBM Brier score at all origins, while GBM's 2018 equal-frequency calibration error increases slightly.
- Retained archived variable-horizon results as historical diagnostics. Explained their candidate-population and feature-time differences. Historical MeSH indexing availability and LLM pretraining leakage remain unresolved.
- Added verified recent primary references. No competitors were rerun and no cross-paper performance ranking is asserted.

## Reproducibility and verification

Inputs are the existing `research/results/temporal.json`, source pipeline, and EVALUATION.md. Benchmark values were not changed or regenerated. The appendix records the corpus and vocabulary SHA-256 values and run libraries. `results_all.csv` is derived directly from JSON.

From `research/icml2027`:

```sh
python make_results.py --results ../results/temporal.json
tectonic main_en.tex --keep-logs --keep-intermediates
cp main_en.pdf manuscript.pdf
```

For a traditional LaTeX setup, run `pdflatex main_en`, `bibtex main_en`, then `pdflatex main_en` twice. Select `main_en.tex` as the Overleaf root.

The compiled PDF has 11 pages. Main content ends on page 6, references occupy page 7, and the single-column appendix occupies pages 8–11. All pages and the generated figure were rendered and visually inspected. There are no unresolved citations or overfull-box warnings. Harmless underfull-box warnings remain in justified text. The anonymous author block is appropriate for a review draft and must be replaced only according to the eventual submission route.

## Primary-source verification

| Work or guidance | Verified source | Use |
| --- | --- | --- |
| ICML 2027 | https://icml.cc/Conferences/2027/CallForPapers | Eight-page main-text limit, unlimited references/appendix, anonymity and AI disclosure. Final submission package still needs author review. |
| ConceptDrift | https://pubmed.ncbi.nlm.nih.gov/41148039/ | Temporal, structural and semantic concept evolution. Bioinformatics 41(11), btaf563, 2025. |
| ENQUIRE | https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1012745 | Network-guided expansion of gene–MeSH co-occurrence literature. PLOS Computational Biology 21(2), 2025. |
| SciAgents | https://pmc.ncbi.nlm.nih.gov/articles/PMC12138853/ | Graph-conditioned agent hypothesis development. Final issue 2025, first online December 2024. |
| SciMuse | https://pmc.ncbi.nlm.nih.gov/articles/PMC13778657/ | Final PNAS 2026 study by Xuemei Gu and Mario Krenn. Expert-interest comparison motivates matched baselines. |
| BioDisco | https://ijcai.org/proceedings/2026/752 | Dual-mode evidence, iterative feedback and temporal evaluation. |
| THGAgents | https://ijcai.org/proceedings/2026/776 | Dynamic causal reasoning and traceable hypothesis generation. |
| GCN | https://arxiv.org/abs/1609.02907 | GCN baseline. |
| node2vec | https://doi.org/10.1145/2939672.2939754 | Second-order random-walk baseline. |
| SEAL | https://arxiv.org/abs/1802.09691 | Enclosing-subgraph precedent. Bounded adaptation and pooling differences are explicit. |
| TransE | https://proceedings.neurips.cc/paper_files/paper/2013/hash/1cecc7a77928ca8133fa24680a88d2f9-Abstract.html | Single-relation embedding baseline. |
| Saito and Rehmsmeier | https://doi.org/10.1371/journal.pone.0118432 | Precision–recall under imbalance. |
| DeLong et al. | https://pubmed.ncbi.nlm.nih.gov/3203132/ | Paired AUROC covariance comparison, with dependence limitations stated. |

## Remaining scientific work

The main research objective needs matched agent/retrieval ablations, a pilot and blinded expert study, preregistered acceptance criteria, null-model convergence and sensitivity analyses, and prospective tasks. Broader datasets and topic/institution robustness tests are also pending. A full PubMed mirror, persistent backend, live five-role provider orchestration and automatic NeuriCo service are not deployed. Cloud hosting was explicitly deferred. The manuscript documents the proposal, the executed benchmark and the scientific work still needed to test the full objective.
