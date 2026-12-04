import { researchIntents } from "../src/lib/research-intent.ts";
import ts from "typescript";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import vm from "node:vm";

const output = ts.transpileModule(readFileSync("src/lib/discovery.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
vm.runInNewContext(output, { exports });
const { discover, buildAdjacency } = exports;
const corpus = JSON.parse(gunzipSync(readFileSync("public/data/corpus.json.gz")));
const firstYears = new Map();
for (const article of corpus.articles) {
  const ids = [...new Set(article[3].map((index) => corpus.concepts[index][0]))].sort();
  for (let a = 0; a < ids.length; a++)
    for (let c = a + 1; c < ids.length; c++) {
      const key = ids[a] + "|" + ids[c];
      firstYears.set(key, Math.min(firstYears.get(key) ?? Infinity, article[1]));
    }
}
const index = JSON.parse(readFileSync("public/data/index.json"));
const requestedYears = process.argv.slice(2).map(Number);
for (const year of requestedYears.length ? requestedYears : index.cutoffs) {
  const published = [2006, 2010, 2014, 2018].includes(year);
  const path = published
    ? `public/data/candidates-${year}.json`
    : `public/data/annual/${year}.json.gz`;
  const bundle = published ? null : JSON.parse(gunzipSync(readFileSync(path)));
  const graph = published
    ? JSON.parse(readFileSync(`public/data/graph-${year}.json`))
    : bundle.graph;
  const pairs = discover(graph, buildAdjacency(graph), {
    mode: "global",
    sampleNodes: 200,
    randomSeed: year,
    limit: Infinity,
  });
  // Remove pre-existing links from the complete local incidence table before truncating.
  const eligible = pairs.filter((pair) => {
    const first = firstYears.get([graph.nodes[pair.a].id, graph.nodes[pair.c].id].sort().join("|"));
    return first === undefined || first > year;
  });
  const selected = new Set(),
    bridgeCounts = new Map(),
    intentCounts = new Map();
  function keep(pair) {
    const b = pair.bridges[0];
    if (selected.has(pair) || (bridgeCounts.get(b) ?? 0) >= 6) return;
    selected.add(pair);
    bridgeCounts.set(b, (bridgeCounts.get(b) ?? 0) + 1);
    for (const intent of researchIntents(graph.nodes[pair.a], graph.nodes[pair.c]))
      intentCounts.set(intent, (intentCounts.get(intent) ?? 0) + 1);
  }
  for (const pair of eligible)
    if (
      researchIntents(graph.nodes[pair.a], graph.nodes[pair.c]).some(
        (id) => (intentCounts.get(id) ?? 0) < 18,
      )
    )
      keep(pair);
  for (const pair of eligible) {
    if (selected.size >= 300) break;
    keep(pair);
  }
  const items = eligible
    .filter((pair) => selected.has(pair))
    .map((pair, rank) => {
      const a = graph.nodes[pair.a],
        c = graph.nodes[pair.c];
      const first = firstYears.get([a.id, c.id].sort().join("|")) ?? null;
      return {
        rank: rank + 1,
        a: a.label,
        c: c.label,
        a_ui: a.id,
        c_ui: c.id,
        prob: pair.prob,
        priority: pair.priority,
        bridgeSpecificity: pair.bridgeSpecificity,
        selection_method: "rare-bridges-v2",
        confirmed: first != null && first > year,
        first_year: first,
        lead_time_years: first != null && first > year ? first - year : null,
        intermediaries: pair.bridges.map((b) => graph.nodes[b].label),
        features: {},
      };
    })
    .filter((pair) => pair.first_year == null || pair.first_year > year)
    .map((pair, rank) => ({ ...pair, rank: rank + 1 }));
  const candidates = { cutoff_year: year, selection_method: "rare-bridges-v2", items };
  mkdirSync("public/data/discovery", { recursive: true });
  writeFileSync(`public/data/discovery/${year}.json`, JSON.stringify(candidates));
  console.log(year, items.length);
}
