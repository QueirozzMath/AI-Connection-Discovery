// Prepare a shared, frozen pre-cutoff corpus from explicit, pre-registered PMIDs
// or endpoint/topic MeSH postings. Run in the real checked-out repository.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { evidenceIndex, planEvidence } from "../../src/lib/evidence.ts";
import { efetch } from "../../src/lib/pubmed.server.ts";
import { eligible } from "../../src/lib/investigation/core.ts";
const [specFile, output = "frozen-cases.json"] = process.argv.slice(2);
if (!specFile) {
  console.error(
    "Usage: node research/investigation/freeze-cases.mjs case-spec.json frozen-cases.json",
  );
  process.exit(2);
}
const hash = (b) => createHash("sha256").update(b).digest("hex");
const root = resolve(import.meta.dirname, "../..");
const read = (p) => readFileSync(resolve(root, p));
const corpusBytes = read("public/data/corpus.json.gz"),
  corpus = JSON.parse(gunzipSync(corpusBytes));
const vocabBytes = read("public/data/mesh-vocabulary.json.gz"),
  vocab = JSON.parse(gunzipSync(vocabBytes));
const specs = JSON.parse(readFileSync(specFile, "utf8"));
if (!Array.isArray(specs) || !specs.length || specs.length > 100)
  throw new Error("Expected 1–100 pre-registered cases.");
const ids = new Set(),
  cases = [];
for (const spec of specs) {
  if (
    typeof spec.id !== "string" ||
    ids.has(spec.id) ||
    !Number.isInteger(spec.cutoff) ||
    !spec.a ||
    !spec.c ||
    spec.a === spec.c
  )
    throw new Error("Invalid case");
  ids.add(spec.id);
  const rawGraph = read("public/data/graph-" + spec.cutoff + ".json"),
    graph = JSON.parse(rawGraph);
  if (graph.meta.cutoff_year !== spec.cutoff || graph.meta.demo)
    throw new Error("Not a real matching cutoff graph");
  const a = graph.nodes.find((n) => n.id === spec.a),
    c = graph.nodes.find((n) => n.id === spec.c);
  if (!a || !c) throw new Error("Use actual MeSH descriptor IDs in spec");
  const candidate = {
    a: a.label,
    c: c.label,
    a_ui: a.id,
    c_ui: c.id,
    rank: 0,
    prob: 0,
    confirmed: false,
    first_year: null,
    lead_time_years: null,
    intermediaries: [],
    features: {},
  };
  const index = evidenceIndex(corpus, spec.cutoff);
  const short = planEvidence(candidate, graph, index, vocab, 2).slice(0, 2);
  const long = planEvidence(candidate, graph, index, vocab, 4).slice(0, 3 - short.length);
  const plans = [...short, ...long].map((p) => ({ nodes: p.nodes, arms: p.arms }));
  if (!plans.length) throw new Error("No eligible anchored graph path: " + spec.id);
  // Pool selection does not use the candidate paths, future edges or model output.
  // Explicit PMIDs are preferred and must be pre-registered. Otherwise use endpoint/topic postings.
  const topics = new Set([a.id, c.id, ...(Array.isArray(spec.topics) ? spec.topics : [])]);
  let pmids;
  if (Array.isArray(spec.pmids) && spec.pmids.length) {
    if (
      spec.pmids.length > 600 ||
      spec.pmids.some((p) => typeof p !== "string" || !/^\d{1,10}$/.test(p))
    )
      throw new Error("Invalid explicit PMID pool");
    pmids = [...new Set(spec.pmids)];
  } else {
    const cap = spec.poolSize ?? 250;
    if (!Number.isInteger(cap) || cap < 30 || cap > 600) throw new Error("poolSize range 30–600");
    const rows = corpus.articles.filter(
      (r) => r[1] <= spec.cutoff && r[3].some((i) => topics.has(corpus.concepts[i][0])),
    );
    // Stable pseudo-random independent of the graph path and holdout status; same pool for all modes.
    pmids = [...new Set(rows.map((r) => r[0]))]
      .map((p) => [p, hash(spec.id + ":" + p)])
      .sort((a, b) => a[1].localeCompare(b[1]))
      .slice(0, cap)
      .map((r) => r[0]);
  }
  const papers = [];
  for (let i = 0; i < pmids.length; i += 50) {
    const batch = pmids.slice(i, i + 50);
    const rows = await efetch(batch);
    papers.push(...rows.filter((p) => batch.includes(p.pmid) && eligible(p, spec.cutoff)));
  }
  cases.push({
    id: spec.id,
    a: a.label,
    c: c.label,
    cutoff: spec.cutoff,
    planRevision: hash(rawGraph),
    plans,
    papers,
    selection: {
      method: spec.pmids?.length ? "pre-registered PMIDs" : "endpoint/topic postings, hash sampled",
      topics: [...topics],
      requestedPmids: pmids,
    },
  });
  console.log(
    spec.id +
      ": " +
      papers.length +
      "/" +
      pmids.length +
      " usable pre-cutoff abstracts, " +
      plans.length +
      " plans",
  );
}
writeFileSync(
  output,
  JSON.stringify(
    {
      revision: hash(corpusBytes) + ":" + hash(vocabBytes),
      frozenAt: new Date().toISOString(),
      cases,
    },
    null,
    2,
  ),
);
console.log("Frozen case pool written to " + output);
