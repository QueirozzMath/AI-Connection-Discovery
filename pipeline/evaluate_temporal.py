#!/usr/bin/env python3
"""Rolling, fixed-horizon evaluation of new MeSH co-indexing in the shipped sample.

Run from the repository root with thread counts capped, see research/EVALUATION.md.
No network or external services. Current annotations are not historical snapshots.
"""
import argparse
import gzip
import hashlib
import json
import platform
import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import scipy
import sklearn
from scipy import sparse
from scipy.special import logit
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

from temporal_embeddings import enclosing_graphs, gcn_scores, node2vec, subgraph_scores, transe

# Prespecified bibliographic stoplist, kept apart from the supervised predictors.
GENERIC = set(("humans|animals|male|female|adult|aged|middle aged|adolescent|child|infant|"
               "young adult|mice|rats|time factors|risk factors|treatment outcome|follow-up studies|"
               "retrospective studies|prospective studies|cohort studies|cross-sectional studies|"
               "case-control studies|sensitivity and specificity|reproducibility of results|public health|"
               "gene expression|proteins|dna|rna|cells|molecular sequence data|amino acid sequence|"
               "base sequence|biological phenomena|chemical phenomena|chemistry, physical|water|"
               "water supply|statistics as topic").split("|"))
BROAD = re.compile(r"^(history(?:,| of|$)|research$|population(?:$| dynamics$)|demography$|"
                   r"developed countries$|developing countries$|forecasting$|anatomy$|medical illustration$|"
                   r"risk assessment$|rats, inbred strains$|mice, inbred strains$)")
FEATURES = ["common_neighbors", "adamic_adar", "ra", "jaccard", "log_degree_product",
            "weighted_cosine", "log_min_publications", "log_max_publications",
            "min_growth", "max_growth"]
TEST_CUTOFFS = (2006, 2010, 2014, 2018)
HORIZON = 4


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def event_year(row, clock):
    """Two retrospective sensitivity analyses, neither a historical snapshot."""
    publication = row["year"]
    if type(publication) is not int or not 1800 <= publication <= 2100:
        raise ValueError("Invalid publication year")
    if clock == "publication":
        return publication
    if clock not in ("index", "revision"):
        raise ValueError("Unknown temporal basis")
    dates = row.get("chronology")
    if not isinstance(dates, dict):
        raise ValueError("Missing chronology. Use a fresh ingestion, not legacy JSONL.")
    required = ["pubmed", "completed", "medline"]
    if clock == "revision":
        required.append("revised")
    if any(type(dates.get(k)) is not int or not 1800 <= dates[k] <= 2100 for k in required):
        return None
    return max([publication] + [dates[k] for k in required])


def check_coverage(years, cutoffs, horizon):
    # A necessary check only. Presence cannot establish full annual coverage.
    need = {t + j for t in cutoffs for j in range(-7, horizon + 1)}
    missing = sorted(need - set(years))
    if missing:
        raise ValueError(f"Missing growth or follow-up years: {missing}")


def load(corpus, vocabulary, clock="publication", audit=None, matched=False):
    years, doc_terms, seen, names, earliest = [], [], set(), {}, {}
    with gzip.open(corpus, "rt") as stream:
        for line in stream:
            row = json.loads(line)
            row["pmid"] = str(row["pmid"]).strip()
            if not row["pmid"].isascii() or not row["pmid"].isdigit() or int(row["pmid"]) <= 0:
                raise ValueError("Invalid PMID")
            row["pmid"] = str(int(row["pmid"]))
            if row["pmid"] in seen:
                raise ValueError(f"Duplicate PMID {row['pmid']}; resolve revisions before evaluation.")
            seen.add(row["pmid"])
            year = event_year(row, clock)
            if year is None or (matched and event_year(row, "revision") is None):
                continue
            terms = {ui: name for ui, name, _ in row["mesh"] if ui.startswith("D")}
            years.append(year)
            doc_terms.append(sorted(terms))
            for ui, name in terms.items():
                if ui not in earliest or year < earliest[ui]:
                    earliest[ui] = year
                    names[ui] = name
    if audit is not None:
        audit.update(input_pmids=len(seen), excluded_missing_dates=len(seen)-len(years),
                     clock=clock, historical_snapshot=False,
                     matched=matched, uses_current_branches=(clock=="publication" and not matched))
    if not years:
        raise ValueError("No records with valid timestamps")
    with gzip.open(vocabulary, "rt") as stream:
        vocab = json.load(stream)
    branches = {r[0]: r[2][0][0] for r in vocab["descriptors"] if r[2]}
    if matched or clock != "publication":
        # Avoid using future branch assignments in the specificity heuristic.
        branches = {}
    uis = sorted(names)
    lookup = {ui: i for i, ui in enumerate(uis)}
    cols = [lookup[ui] for terms in doc_terms for ui in terms]
    indptr = np.r_[0, np.cumsum([len(terms) for terms in doc_terms])]
    incidence = sparse.csr_matrix((np.ones(len(cols), dtype=np.int32), cols, indptr),
                                  shape=(len(years), len(uis)))
    allowed = np.array([not (names[ui].lower() in GENERIC or BROAD.search(names[ui].lower()) or
                            branches.get(ui) in ("Z", "M", "V")) for ui in uis])
    return np.array(years), incidence, allowed, vocab["version"]


def rsum(mat):
    return np.asarray(mat.sum(axis=1)).ravel()


def observed(mat, a, b):
    # Advanced indexing on scipy matrix returns (1,n).
    return np.asarray(mat[a, b]).ravel()


def draw_candidates(adj, supported, count, rng):
    """Uniform without replacement over eligible unordered pairs, independent of labels."""
    n = adj.shape[0]
    possible = n*(n-1)//2
    rows = np.arange(n, dtype=np.int64)
    offsets = possible - (n-rows)*(n-rows-1)//2
    order = rng.permutation(possible)
    chunks, found = [], 0
    for start in range(0, possible, 4096):
        ids = order[start:start+4096]
        a = np.searchsorted(offsets, ids, side="right") - 1
        b = a + 1 + ids - offsets[a]
        unseen = observed(adj, a, b) == 0
        a, b = a[unseen], b[unseen]
        common = (supported[a].multiply(supported[b])).getnnz(axis=1) > 0
        chunks.append(np.column_stack((a[common], b[common])))
        found += np.count_nonzero(common)
        if found >= count:
            break
    if found < count:
        raise ValueError(f"Only {found} eligible pairs; request a smaller cohort")
    return np.concatenate(chunks)[:count].astype(np.int32)


@dataclass
class Snapshot:
    adj: sparse.csr_matrix
    node_features: np.ndarray
    pairs: np.ndarray
    y: np.ndarray
    x: np.ndarray
    ra_supported: np.ndarray
    ra_rare_degree: np.ndarray
    ra_specific: np.ndarray
    smallest_bridge_degree: np.ndarray
    n2v: np.ndarray
    translation: np.ndarray
    local: tuple
    meta: dict


def snapshot(data, cutoff, sample, seed, *, structural_only=False):
    years, incidence, allowed, _ = data
    past = incidence[years <= cutoff]
    pubs_all = np.asarray(past.sum(axis=0)).ravel()
    idx = np.flatnonzero(pubs_all >= 12)
    pubs = pubs_all[idx]
    past = past[:, idx].tocsr()
    counts = (past.T @ past).tocsr()
    counts.setdiag(0)
    counts.eliminate_zeros()
    adj = counts.astype(np.float32)
    adj.data.fill(1)
    adj.sort_indices()
    supported = counts.copy()
    supported.data = (supported.data >= 2).astype(np.int8)
    supported.eliminate_zeros()
    degree = np.diff(adj.indptr)
    boundary = float(np.quantile(degree, .9))
    not_hub = degree <= boundary
    informative = not_hub & allowed[idx]
    prior_four = np.asarray(incidence[(years > cutoff-8) & (years <= cutoff-4)][:, idx].sum(axis=0)).ravel()
    last_four = np.asarray(incidence[(years > cutoff-4) & (years <= cutoff)][:, idx].sum(axis=0)).ravel()
    growth = np.log((1+last_four) / (1+prior_four))
    weighted = counts.copy().astype(np.float64)
    weighted.data = np.log1p(weighted.data)
    norms = np.sqrt(rsum(weighted.multiply(weighted)))
    node_feat = np.column_stack((np.log1p(pubs), np.log1p(degree), np.log1p(rsum(counts)),
                                 growth, np.log1p(last_four), np.log1p(prior_four)))
    node_feat = StandardScaler().fit_transform(node_feat).astype(np.float32)
    pairs = draw_candidates(adj, supported, sample, np.random.default_rng(seed + cutoff))
    inv = 1 / np.maximum(degree, 1)
    aa_weights = 1 / np.log(np.maximum(degree, 2))
    # A one-sided node is never a shared neighbour of two distinct concepts.
    xs, ra_arm, ra_degree, rare, maxdeg = [], [], [], [], []
    for block in np.array_split(pairs, max(1, len(pairs)//1024)):
        a, b = block.T
        edges = adj[a].multiply(adj[b])
        common = edges.getnnz(axis=1)
        joint = supported[a].multiply(supported[b])
        denom = np.maximum(norms[a]*norms[b], 1e-12)
        cosine = rsum(weighted[a].multiply(weighted[b])) / denom
        xs.append(np.column_stack((common, edges @ aa_weights, edges @ inv,
                                   common / (degree[a]+degree[b]-common),
                                   np.log1p(degree[a].astype(float)*degree[b]), cosine,
                                   np.log1p(np.minimum(pubs[a],pubs[b])), np.log1p(np.maximum(pubs[a],pubs[b])),
                                   np.minimum(growth[a],growth[b]), np.maximum(growth[a],growth[b]))))
        ra_arm.append(joint @ inv)
        ra_degree.append(joint @ (inv*not_hub))
        rare.append(joint @ (inv*informative))
        # Unfiltered RA's strongest eligible bridge has the LOWEST degree. For
        # this diagnostic we store its degree; all candidates have such a bridge.
        best = np.minimum.reduceat(degree[joint.indices], joint.indptr[:-1])
        maxdeg.append(best)
    post = incidence[(years > cutoff) & (years <= cutoff+HORIZON)][:, idx]
    labels = observed((post.T @ post).tocsr(), *pairs.T) > 0
    if not 0 < np.count_nonzero(labels) < len(labels):
        raise ValueError("Both outcome classes required for each fold")
    if structural_only:
        return pairs, labels, np.concatenate(xs)[:, 2], np.concatenate(rare)
    emb = node2vec(adj, seed + cutoff)
    n2v = np.einsum("ij,ij->i", emb[pairs[:,0]], emb[pairs[:,1]])
    translation = transe(adj,pairs,seed+cutoff)
    local = enclosing_graphs(adj,pairs,seed+cutoff)
    meta = {"cutoff": cutoff, "label_years": [cutoff+1,cutoff+HORIZON],
            "pre_articles": past.shape[0], "followup_articles": post.shape[0],
            "nodes": len(idx), "edges": int(adj.nnz//2), "degree_p90": boundary,
            "nodes_above_p90": int((~not_hub).sum()), "sample": len(pairs),
            "positives": int(labels.sum()), "prevalence": float(labels.mean())}
    return Snapshot(adj, node_feat, pairs, labels, np.concatenate(xs), np.concatenate(ra_arm),
                    np.concatenate(ra_degree), np.concatenate(rare), np.concatenate(maxdeg), n2v, translation, local, meta)


def rank_metrics(y, scores):
    # Stable random cohort order breaks score ties for operational P@100 only.
    selected = np.argsort(-scores, kind="stable")[:100]
    return {"ap": float(average_precision_score(y, scores)),
            "auroc": float(roc_auc_score(y, scores)), "precision_at_100":float(y[selected].mean())}


def platt(cal_scores, labels, test_scores):
    z = StandardScaler().fit(cal_scores[:,None])
    model = LogisticRegression(C=1., max_iter=300)
    model.fit(z.transform(cal_scores[:,None]), labels)
    return model.predict_proba(z.transform(test_scores[:,None]))[:,1]


def calibration(y, p):
    groups = np.array_split(np.argsort(p, kind="stable"), 10)
    ece = sum(len(g)*abs(y[g].mean()-p[g].mean()) for g in groups)/len(y)
    return {"brier": float(brier_score_loss(y,p)), "ece_quantile_10": float(ece),
            "mean_prediction": float(p.mean())}


def bootstrap(test, scores, seed, replicates=500):
    """Paired vertex-level bootstrap, edges weighted by endpoint multiplicity.

    Reused node weights preserve endpoint clustering. This conditional analysis
    does not quantify uncertainty about the source corpus or retraining.
    """
    y, pairs = test.y, test.pairs
    n = test.adj.shape[0]
    # Group ties for weighted non-interpolated AP, sort each vector only once.
    lists = {}
    for name, values in scores.items():
        order = np.argsort(-values, kind="stable")
        end = np.r_[np.flatnonzero(np.diff(values[order])), len(order)-1]
        lists[name] = (order, end, y[order])
    rng = np.random.default_rng(seed)
    results = {n: [] for n in scores}
    for _ in range(replicates):
        count = np.bincount(rng.integers(n,size=n),minlength=n)
        weights = count[pairs[:,0]] * count[pairs[:,1]]
        if not np.any(weights[y]):
            continue
        for name,(idx,end,truth) in lists.items():
            w = weights[idx]
            tp = np.cumsum(w*truth)[end]
            pred = np.cumsum(w)[end]
            ap = np.dot(np.diff(tp,prepend=0), tp / np.maximum(pred,1)) / tp[-1]
            results[name].append(ap)
    def interval(vals):
        return [float(p) for p in np.quantile(vals,[.025,.975])]
    return {"replicates":replicates, "ap_ci95": {n:interval(v) for n,v in results.items()},
            "ap_gbm_minus_ra_ci95": interval(np.subtract(results["gbm"],results["ra"]))}


def paired_delong(y, first, second):
    """Paired DeLong w/ midrank ties, compared to RA chosen in advance."""
    from math import erfc, sqrt
    def influences(p):
        pos,neg = p[y],p[~y]
        neg = np.sort(neg)
        # Keep ordering of cases and controls identical for the paired difference.
        v_pos = (np.searchsorted(neg,pos,"left")+np.searchsorted(neg,pos,"right"))/(2*len(neg))
        spos, raw_neg = np.sort(pos), p[~y]
        v_neg = 1 - (np.searchsorted(spos,raw_neg,"left")+np.searchsorted(spos,raw_neg,"right"))/(2*len(pos))
        return v_pos,v_neg
    a,b = influences(first)
    c,d = influences(second)
    diff = float(np.mean(a-c))
    var = np.var(a-c,ddof=1)/len(a) + np.var(b-d,ddof=1)/len(b)
    if var <= 0:
        return {"delta_auc":diff, "standard_error":0., "p": None}
    se = sqrt(var)
    return {"delta_auc":diff, "standard_error":se, "p":erfc(abs(diff)/(sqrt(2)*se))}


def evaluate(train, cal, test, seed):
    gbm = HistGradientBoostingClassifier(max_iter=100, max_leaf_nodes=15, learning_rate=.06,
                                         l2_regularization=1., early_stopping=False, random_state=seed)
    gbm.fit(train.x, train.y)
    z = StandardScaler().fit(train.x)
    lr = LogisticRegression(max_iter=500).fit(z.transform(train.x), train.y)
    gcn = gcn_scores(train, [cal,test], seed)
    seal = subgraph_scores(train, [cal,test], seed)
    rank = {}
    for i, dataset in enumerate((cal,test)):
        rank[i] = {name: dataset.x[:,col] for col,name in enumerate(FEATURES[:6])}
        rank[i].update({"ra_supported":dataset.ra_supported, "ra_degree_filtered":dataset.ra_rare_degree,
                        "ra_specific":dataset.ra_specific, "node2vec":dataset.n2v, "gcn":gcn[i],
                        "transe_one_relation":dataset.translation, "drnl_subgraph_gcn":seal[i],
                        "gbm":gbm.predict_proba(dataset.x)[:,1],
                        "logistic":lr.predict_proba(z.transform(dataset.x))[:,1]})
    metrics = {}
    for name, raw in rank[1].items():
        # For supervised probability outputs fit Platt on log-odds, not raw p.
        a = rank[0][name]
        if name in ("gbm","logistic"):
            p = platt(logit(np.clip(a,1e-9,1-1e-9)), cal.y, logit(np.clip(raw,1e-9,1-1e-9)))
        else:
            p = platt(a, cal.y, raw)
        metrics[name] = {**rank_metrics(test.y,raw), "calibrated": calibration(test.y,p)}
        if name in ("gbm","logistic"):
            metrics[name]["uncalibrated"] = calibration(test.y, raw)
    metrics["previous_prevalence"] = {"calibrated": calibration(test.y, np.full(len(test.y),cal.y.mean()))}
    retained = test.ra_specific > 0
    by_filter = {"retained_n": int(retained.sum()), "retained_positives": int(test.y[retained].sum()),
                 "retention": float(retained.mean()), "outcome_recall":float(test.y[retained].sum()/test.y.sum()),
                 "retained_prevalence": float(test.y[retained].mean()),
                 "prevalence_after_degree_only":float(test.y[test.ra_rare_degree>0].mean()),
                 "only_hub_bridges_fraction": float((test.smallest_bridge_degree>test.meta["degree_p90"]).mean()),
                 "ap_on_retained": {name:float(average_precision_score(test.y[retained],rank[1][name][retained]))
                                    for name in ("ra","ra_supported","ra_specific","gbm")}}
    ci = bootstrap(test, {n:rank[1][n] for n in ("ra","gbm","gcn","node2vec","ra_specific")}, seed)
    return {"train_cutoff":train.meta["cutoff"],"calibration_cutoff":cal.meta["cutoff"],
            "test_cutoff":test.meta["cutoff"], "metrics":metrics, "filter":by_filter,
            "uncertainty":ci, "paired_delong_gbm_minus_ra":paired_delong(test.y,rank[1]["gbm"],rank[1]["ra"])}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus",type=Path,default=Path("pipeline/cache/pubmed_corpus.jsonl.gz"))
    parser.add_argument("--vocabulary",type=Path,default=Path("public/data/mesh-vocabulary.json.gz"))
    parser.add_argument("--output",type=Path,default=Path("research/results/temporal.json"))
    parser.add_argument("--sample",type=int,default=80000)
    parser.add_argument("--seed",type=int,default=17)
    parser.add_argument("--clock", choices=("publication", "index", "revision"),
                        default="publication", help="Retrospective event year for both features and labels")
    parser.add_argument("--matched", action="store_true",
                        help="Keep complete cases and disable current branch filters under all clocks")
    args = parser.parse_args()
    if (args.matched or args.clock != "publication") and args.output.resolve() == Path("research/results/temporal.json").resolve():
        parser.error("Specify a separate --output for the sensitivity analysis")
    if args.sample < 1000:
        parser.error("--sample must be at least 1,000")
    with threadpool_limits(limits=2):
        audit = {}
        data = load(args.corpus,args.vocabulary,args.clock,audit,args.matched)
        years = data[0]
        years_used = sorted({t+j for t in TEST_CUTOFFS for j in (-8,-4,0)})
        check_coverage(years,years_used,HORIZON)
        cohorts = {}
        result = {"temporal_audit":audit, "corpus_sha256":digest(args.corpus), "vocabulary_sha256":digest(args.vocabulary),
                  "articles":len(years), "years":[int(years.min()),int(years.max())],
                  "mesh_edition":data[3], "features":FEATURES, "horizon":HORIZON,
                  "seed":args.seed, "sample_per_origin":args.sample, "min_prior_articles":12,
                  "versions":{"python":platform.python_version(),"numpy":np.__version__,
                              "scipy":scipy.__version__,"sklearn":sklearn.__version__},
                  "snapshots":[], "folds":[]}
        for year in years_used:
            print(f"Constructing {year}", flush=True)
            cohorts[year] = snapshot(data,year,args.sample,args.seed)
            result["snapshots"].append(cohorts[year].meta)
            print(cohorts[year].meta, flush=True)
        for year in TEST_CUTOFFS:
            print(f"Evaluating {year}", flush=True)
            fold = evaluate(cohorts[year-8],cohorts[year-4],cohorts[year],args.seed+year)
            result["folds"].append(fold)
            print({k:round(v.get("ap",0),5) for k,v in fold["metrics"].items()}, flush=True)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")

if __name__ == "__main__":
    main()
