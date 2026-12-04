from pathlib import Path
import argparse,json
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
parser=argparse.ArgumentParser();parser.add_argument('--results',type=Path,default=Path('../results/temporal.json'));args=parser.parse_args()
root=Path(__file__).parent
j=json.loads(args.results.read_text());fs=j['folds'];(root/'figures').mkdir(exist_ok=True)
plt.rcParams.update({'pdf.use14corefonts':True,'font.family':'sans-serif','font.sans-serif':['Helvetica'],'font.size':9})
fig,ax=plt.subplots(figsize=(3.3,2.0))
x=range(len(fs));w=.33
ax.bar([i-w/2 for i in x],[100*f['filter']['retention'] for f in fs],width=w,color='#28657b',label='Candidates retained')
ax.bar([i+w/2 for i in x],[100*f['filter']['outcome_recall'] for f in fs],width=w,color='#b37835',label='Future links retained')
ax.set_xticks(list(x),[f['test_cutoff'] for f in fs]);ax.set_ylim(0,60);ax.set_ylabel('Fraction of full cohort (%)');ax.set_xlabel('Forecast origin');ax.legend(frameon=False,fontsize=8,loc='upper left');ax.spines[['top','right']].set_visible(False);fig.tight_layout(pad=.6);fig.savefig(root/'figures/bridge_tradeoff.pdf');fig.savefig(root/'figures/bridge_tradeoff.png',dpi=220);plt.close(fig)

def table(headers, rows, spec):
 return '\\begin{center}\\small\n\\begin{tabular}{'+spec+'}\\toprule\n'+' & '.join(headers)+' \\\\\\midrule\n'+'\n'.join(' & '.join(map(str,row))+' \\\\' for row in rows)+'\n\\bottomrule\\end{tabular}\\end{center}\n'
a=r'''\section{Release Scope and Provenance}\label{app:audit}
The release contains a browser application, a bibliographic forecasting experiment and a separate generalized-search prototype. The web application uses one structured generation call and a separate, user-triggered later-literature assessment. The experimental Python interface exposes five provider-injected roles. Its unit tests use deterministic mock responses. They establish call separation and validation behavior. They do not establish quality gains from live multi-agent reasoning.

The corpus contains 105,051 distinct PMIDs spanning 1985--2025. The shipped vocabulary contains 31,110 MeSH descriptors and 267,012 term strings from the 2026 edition. The sampled articles contain 16,659 distinct descriptors. The data are stratified by year and broad MeSH branch. These counts describe the released sample and vocabulary. They do not constitute a census of PubMed.

The benchmark input identifiers are recorded in the experiment JSON. Corpus SHA-256 is \nolinkurl{'''+j['corpus_sha256']+r'''} and vocabulary SHA-256 is \nolinkurl{'''+j['vocabulary_sha256']+r'''}.
Python 3.12.16, NumPy 2.3.5, SciPy 1.17.0 and scikit-learn 1.8.0 were recorded for the empirical run. Two CPU threads were used. No external embedding model was downloaded. The random seed is 17. The execution report records a second run with identical metrics. The synthetic regression suite includes mutation of all future records, tied-score DeLong checks, subgraph-label checks and symmetric TransE scoring.

\section{Fixed-Horizon Benchmark Specifications}\label{app:fixed}
At each origin, include descriptors occurring in at least 12 earlier articles and form the complete historical co-indexing graph induced by those descriptors. Enumerate unordered nonedges with at least one common neighbor having two supporting PMIDs on each arm, then draw 80,000 distinct pairs from a seeded random permutation. The later documents determine only the binary outcome. Degrees, growth, publication frequencies, normalization and graph embeddings are recomputed at the corresponding snapshot.

'''
a+=table(['Test origin','Training outcomes','Calibration outcomes','Test outcomes','Positives'],[[f['test_cutoff'],f"{f['train_cutoff']+1}--{f['train_cutoff']+4}",f"{f['calibration_cutoff']+1}--{f['calibration_cutoff']+4}",f"{f['test_cutoff']+1}--{f['test_cutoff']+4}",j['snapshots'][i+2]['positives']] for i,f in enumerate(fs)],'rrrrr')
a+=r'''
The learned models use ten numeric features. They are common neighbors, Adamic--Adar, RA, Jaccard, log degree product, log-weighted cosine, minimum and maximum log publication count, and minimum and maximum five-year publication growth. Logistic regression standardizes training predictors and uses its default regularization. Gradient boosting has 100 iterations, learning rate .06, at most 15 leaves and L2 penalty 1, with early stopping disabled. A two-layer GCN has 16 hidden and 8 output channels and a symmetric endpoint decoder. Node2vec uses four walks of length 16, return parameter 1, exploration parameter 2, 24 coordinates, a context window of 2 and three negative contexts in one training pass. TransE uses 24 coordinates, a single relation and five passes with margin-one L2 ranking loss. Pairs are scored by mean distance in both orientations. The subgraph model retains a bounded one-hop enclosure, including at most two common and two exclusive neighbors per endpoint, double-radius node labels and a masked-mean GCN readout. These are compact CPU baselines with stated deviations from the original systems \citep{gcn2017,node2vec2016,transe2013,seal2018}.

Platt calibration uses the immediately preceding origin, standardizing each score and fitting a logistic slope and intercept. Probability scores are transformed to log odds before calibration. Equal-frequency calibration error is the sample-size-weighted absolute difference between predicted and observed means in ten bins. The previous calibration prevalence supplies the constant baseline.

\subsection{All Ranking Results}
The tables below give point estimates over each entire test cohort. AP is non-interpolated average precision with tied-score groups. P@100 uses seeded candidate order to resolve score ties. Values for the specific-RA ablation include its zero-scored excluded pairs. The full web policy also uses endpoint screening, source support, semantic distance, intent quotas, bridge diversity and bounded enumeration, and is a separate policy from this ablation.
'''
methods=[('Common neighbors','common_neighbors'),('Adamic--Adar','adamic_adar'),('Resource allocation','ra'),('Jaccard','jaccard'),('Log degree product','log_degree_product'),('Weighted cosine','weighted_cosine'),('Supported RA','ra_supported'),('Degree-filtered RA','ra_degree_filtered'),('Specific RA','ra_specific'),('Logistic','logistic'),('GBM','gbm'),('GCN','gcn'),('node2vec','node2vec'),('TransE, one relation','transe_one_relation'),('DRNL subgraph GCN','drnl_subgraph_gcn')]
for metric,label,fmt in [('ap','Average precision','.4f'),('auroc','AUROC','.4f'),('precision_at_100','Precision at 100','.2f')]:
 a+='\\paragraph{'+label+'}\n'+table(['Method',*[str(f['test_cutoff']) for f in fs]],[[name,*[format(f['metrics'][key][metric],fmt) for f in fs]] for name,key in methods],'lrrrr')
a+=r'''\subsection{Calibration and Uncertainty}
The paired vertex bootstrap uses 500 resamples. Resample nodes with replacement, multiply each pair's weight by its endpoint multiplicities, and compute weighted AP using fixed prediction scores. This accounts for shared endpoints within the given candidate sample. It does not refit the models or capture corpus reacquisition, ontology revision or future deployment shift. The GBM-minus-RA AP intervals all include zero. An interval containing zero does not establish model equivalence.
'''
a+=table(['Origin','GBM Brier, raw','GBM Brier, calibrated','AP difference 95\\% interval','DeLong $p$'],[[f['test_cutoff'],f"{f['metrics']['gbm']['uncalibrated']['brier']:.6f}",f"{f['metrics']['gbm']['calibrated']['brier']:.6f}",f"[{f['uncertainty']['ap_gbm_minus_ra_ci95'][0]:.4f}, {f['uncertainty']['ap_gbm_minus_ra_ci95'][1]:.4f}]",f"{f['paired_delong_gbm_minus_ra']['p']:.3f}"] for f in fs],'rrrrr')
a+=r'''
The paired DeLong implementation computes placement values with half credit for tied positive--negative scores and uses the covariance of paired case and control contributions. Its ordinary independence assumptions are imperfect for graph pairs sharing nodes. It is retained as a diagnostic alongside the vertex-resampled AP analysis. Model comparisons are conditional on the fixed hyperparameters and one training seed.

\subsection{Candidate-Selection Coverage}
'''
a+=table(['Origin','Retained pairs','Retained positives','Pair retention','Outcome coverage','Retained prevalence'],[[f['test_cutoff'],f['filter']['retained_n'],f['filter']['retained_positives'],f"{100*f['filter']['retention']:.2f}\\%",f"{100*f['filter']['outcome_recall']:.2f}\\%",f"{100*f['filter']['retained_prevalence']:.2f}\\%"] for f in fs],'rrrrrr')
a+=r'''
Between 93.39\% and 93.79\% of eligible pairs had only supported bridges above the degree 90th percentile. High-degree concepts therefore dominate the available two-hop search space in this sample. Dropping them gives a smaller enriched subset and removes over half the later co-indexings. Biological coherence, literature originality and scientific interest were not labeled in this experiment.

\section{Archived Diagnostics and Temporal Audit}
The earlier JSON artifacts use 120,000 sampled candidate pairs per origin and variable post-cutoff follow-up ending in 2025. The table transcribes their values, without regenerating that training pipeline. They describe an earlier task and predictor population.
'''
a+=table(['Origin','Positives','GBM AUROC','RA AUROC','GBM P@100'],[[2006,2369,'.8751','.8671','.34'],[2010,1256,'.8520','.8569','.12'],[2014,632,'.8392','.8586','.04'],[2018,228,'.8080','.8489','.02']],'rrrrr')
a+=r'''
RA exceeds GBM AUROC in three of the four archived artifacts. In 2018, GBM's archived Brier score is .002428, whereas a constant-zero prediction has Brier score $228/120000=.001900$. A small absolute Brier score under extreme imbalance therefore needs a prevalence reference. The 16 later-observed pairs among the archived top 500 are bibliographic observations. No mechanistic judgments were recorded for those pairs.

The source audit found that the earlier corpus pipeline computed node eligibility and growth at the evaluation cutoff and reused those quantities for the earlier training graph. For the 2018 artifact, the training graph ends in 2012 while those quantities can include 2013--2018 data. Dynamic visual cutoffs reuse a nearest exported model, which can come from a later origin. Exported graph edges are capped for rendering, so an absent visible edge can occur in the analytical graph. The fixed-horizon experiment described above recomputes snapshot features and checks absence against all historical sample edges. It still uses a modern vocabulary and publication years. Historical indexing availability and LLM pretraining contamination remain unresolved.

\section{Application and Research-Module Contracts}
The web selector removes generic or highly prevalent descriptors, requires two occurrences on each bridge arm, excludes intermediaries strictly above the graph's degree 90th percentile and rejects endpoint profile cosine above .65. It favors specific bridges through source support, normalized association and inverse square-root bridge degree, followed by a semantic-separation heuristic. The exported candidate portfolio reserves eligible items for research intents and limits each primary bridge to six targets. These choices are transparent engineering defaults. Their effect on expert-assessed usefulness is unmeasured.

The evidence gate accepts a path only if every edge has at least two distinct PMIDs with a usable abstract and the path contains at least $L+1$ distinct references. PMIDs can still represent related cohorts or derivative reviews. Retrieval attempts to collect four usable abstracts per arm while retaining a two-article minimum. Structured abstracts and publication types are retained, revisions are identified, and known original studies receive priority over reviews. Each arm records its PubMed queries. The web report includes discovery, evidence, criticism, proposed validation and impact. Article-level readings link a claim and limitation to a literal abstract excerpt. The server checks the supplied PMID, arm and excerpt. Such checks establish source membership and quotation provenance, while semantic interpretation remains subject to review. Current metadata are used to screen retractions, with no claim to reconstructing the historical date of a retraction flag. The later-literature assessment is a separate call. It requires abstract-bearing PMIDs and verdict-consistent support, disjoint supporting and contradicting reference sets, and citation membership in the retrieved set. Language switching validates preservation of numerical values and signs. These are output-contract checks rather than tests of scientific entailment. The provider's subjective confidence is not the calibrated link model output.

The publication also includes direct paginated PDF export with an embedded Unicode font and links to canonical PubMed article pages. It retains an optional NeuriCo handoff through exported idea files and imported external reports. No autonomous NeuriCo research service is deployed by the web host. Bulk XML-to-Parquet conversion with ZSTD, revisions and deletions is implemented as an offline utility. The optional map service remains SQLite-backed. A full PubMed baseline and persistent analytical backend have not been deployed. A remote NCBI index search lets visitors retrieve articles outside the map's sample.

\section{Protocol for the Remaining Agent Evaluation}
The primary outcome is nonduplicate, expert-acceptable hypotheses per fixed retrieval and inference budget. Match pair tasks and documents across selectors, text-only context, ordered paths and shuffled topology. Compare one call, mechanism-plus-critic and five roles with the same backbone. Record all costs, rejections, invalid outputs, network failures and quota failures.

At least two blinded reviewers should score entailment, context compatibility, mechanism coherence, testability and novelty on a 0--3 rubric. A provisional acceptance rule requires 2 on the first four criteria and no fabricated source or unresolved fatal contradiction. Pilot and preregister the rule. Allow unassessable novelty and adjudicate disagreements. Use shared-node or shared-topic uncertainty clusters. Anonymized concepts, hidden selector scores and future-only probes can diagnose memorized associations. Prospective tasks are required to assess unavailable future knowledge. This evaluation remains pending.

\section{Comparison Scope}
'''
a+=table(['System','Relevant operation','Comparison needed'],[['ConceptDrift','Temporal, structural and semantic concept evolution','Matched forecasting corpus and horizon'],['ENQUIRE','Network-guided PubMed corpus expansion','Bounded acquisition cost and coverage'],['SciAgents','Graph-conditioned multi-agent development','Matched dossier and inference budget'],['SciMuse','Personalized graph-conditioned ideation','Blinded interest and usefulness judgments'],['BioDisco','Dual evidence, feedback and temporal evaluation','Matched evidence and agent ablations'],['THGAgents','Traceable causal chains with generator--critic loop','Context-sensitive entailment assessment'],['GraphRAG','Graph-indexed retrieval and synthesis','Matched text-only retrieval baseline']],'lll')
a+=r'''
These systems were not rerun on this benchmark. Their published metrics concern different tasks. Scientific hypothesis-quality gains remain unmeasured.
'''
(root/'appendix_en.tex').write_text(a)
