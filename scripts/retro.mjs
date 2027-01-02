import { methodCount } from "../src/lib/candidate-priority.ts";
// node scripts/retro.mjs <cache from collect-retrospective.py> [local model directory]
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { inferEdges, loadNli, modelId } from "../src/lib/scientific-nli.ts";
import { evidenceRank, compareEvidence } from "../src/lib/discovery-ranking.ts";
import { assessArms } from "../src/lib/evidence.ts";
const dir = process.argv[2],
  read = (f) => JSON.parse(readFileSync(dir + "/" + f));
const docs = new Map(
  readdirSync(dir)
    .filter((f) => /^\d+\.json$/.test(f))
    .flatMap(read)
    .map((p) => [p.pmid, p]),
);
for (const [id, year] of JSON.parse(gunzipSync(readFileSync("public/data/corpus.json.gz")))
  .articles)
  if (docs.has(id)) docs.get(id).year = year;
import { meshIndex, withAliases, usableText } from "../src/lib/edge-findings.ts";
import { mergeOpen } from "../src/lib/open-text.server.ts";
const index = meshIndex(
  JSON.parse(gunzipSync(readFileSync("public/data/mesh-vocabulary.json.gz"))).descriptors,
);
const records = new Map(
  readdirSync(dir + "/open")
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => read("open/" + f))
    .map((m) => [m.pmid, m]),
);
for (const p of docs.values()) {
  const m = records.get(p.pmid);
  if (!m) continue;
  const file = dir + "/open/" + m.pmcid + ".xml";
  try {
    mergeOpen(p, m, p.year, existsSync(file) ? readFileSync(file, "utf8") : undefined);
  } catch {
    console.error("Skipped XML", p.pmid);
  }
}
const stats = {
  abstracts: [...docs.values()].filter((p) => p.abstract.trim().length >= 80).length,
  papers: docs.size,
  texts: [...docs.values()].filter(usableText).length,
  oa: [...docs.values()].filter((p) => p.body).length,
  extra: [...docs.values()].filter((p) => p.europe).length,
};
console.error(stats);
const byName = new Map(
  JSON.parse(gunzipSync(readFileSync("public/data/mesh-vocabulary.json.gz"))).descriptors.map(
    (d) => [d[1], d[0]],
  ),
);
const run = await loadNli(process.argv[3] ?? modelId);
const results = [];
for (const c of read("paths.json")) {
  const arms = c.ids.map((ids, i) => ({
    from: c.names[i],
    to: c.names[i + 1],
    articles: ids.map((id) => docs.get(id)).filter((p) => p && p.year <= c.y),
  }));
  const sample = assessArms(
    arms.map((a) => withAliases(a, index)),
    "",
  );
  const enhanced = await inferEdges(sample, run);
  results.push({
    tools: methodCount(c.names.map((n) => byName.get(n))),
    y: c.y,
    hit: c.hit,
    nli: enhanced.arms.some((a) => a.articles.some((p) => p.nli)),
    original: undefined,
    current: evidenceRank(sample),
    flat: evidenceRank(sample, 0.8, false),
    mean: evidenceRank(sample, 0),
    minimum: evidenceRank(sample, 1),
    hybrid: evidenceRank(enhanced),
  });
}
const report = [];
for (const y of [...new Set(results.map((r) => r.y))].sort()) {
  const pool = results.filter((r) => r.y === y),
    hits = pool.filter((r) => r.hit).length;
  const metrics = {};
  for (const key of ["original", "current", "flat", "mean", "minimum", "hybrid"]) {
    const sorted = pool
      .slice()
      .sort(
        (a, b) =>
          compareEvidence(a[key], b[key]) ||
          (process.argv.includes("--roles") ? a.tools - b.tools : 0),
      );
    let n = 0,
      ap = 0;
    sorted.forEach((x, i) => {
      if (x.hit) ap += ++n / (i + 1);
    });
    metrics[key] = {
      methods: sorted.slice(0, 50).filter((r) => r.tools > 0).length,
      ap: hits ? +(ap / hits).toFixed(5) : null,
      top50: sorted.slice(0, 50).filter((r) => r.hit).length,
    };
  }
  report.push({
    stats,
    y,
    size: pool.length,
    hits,
    nli: pool.filter((r) => r.nli).length,
    metrics,
  });
}
console.log(JSON.stringify(report, null, 2));
