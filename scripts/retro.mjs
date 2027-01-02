// node scripts/retro.mjs <cache from collect-retrospective.py> [local model directory]
import { readFileSync, readdirSync } from "node:fs";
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
const run = await loadNli(process.argv[3] ?? modelId);
const results = [];
for (const c of read("paths.json")) {
  const arms = c.ids.map((ids, i) => ({
    from: c.names[i],
    to: c.names[i + 1],
    articles: ids.map((id) => docs.get(id)).filter((p) => p && p.year <= c.y),
  }));
  const sample = assessArms(arms, "");
  const enhanced = await inferEdges(sample, run);
  results.push({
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
for (const y of [2010, 2015, 2020]) {
  const pool = results.filter((r) => r.y === y),
    hits = pool.filter((r) => r.hit).length;
  const metrics = {};
  for (const key of ["original", "current", "flat", "mean", "minimum", "hybrid"]) {
    const sorted = pool.slice().sort((a, b) => compareEvidence(a[key], b[key]));
    let n = 0,
      ap = 0;
    sorted.forEach((x, i) => {
      if (x.hit) ap += ++n / (i + 1);
    });
    metrics[key] = {
      ap: hits ? +(ap / hits).toFixed(5) : null,
      top50: sorted.slice(0, 50).filter((r) => r.hit).length,
    };
  }
  report.push({ y, size: pool.length, hits, nli: pool.filter((r) => r.nli).length, metrics });
}
console.log(JSON.stringify(report, null, 2));
