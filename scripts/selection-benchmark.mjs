// Rebuild both candidate pools from dated MeSH records, before observing outcomes.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { enumerateOpen, rankFrontier } from "../src/lib/investigation/full-graph.ts";
import { methodCount, orderFrontier, pathFactor } from "../src/lib/candidate-priority.ts";
const { articles, concepts } = JSON.parse(gunzipSync(readFileSync("public/data/corpus.json.gz")));
const id = (r) => concepts[r][0],
  byName = new Map(concepts.map((d, i) => [d[1], i]));
const cases = JSON.parse(readFileSync("src/lib/landmarks.json")).cases;
const years = [1990, 1995, 2000, 2005, 2010, 2015, 2020];
const rows = new Map(),
  counts = new Map(),
  future = new Map();
const results = [],
  trials = [];
for (const y of [...new Set([...years, ...cases.map((c) => c.cut)])].sort()) {
  rows.clear();
  counts.clear();
  future.clear();
  let total = 0;
  for (const [, year, , terms] of articles) {
    if (year > y + 5) continue;
    const graph = year <= y ? rows : future;
    if (year <= y) total++;
    for (const a of terms) {
      if (year <= y) counts.set(a, (counts.get(a) ?? 0) + 1);
      if (!graph.has(a)) graph.set(a, new Map());
      const row = graph.get(a);
      for (const b of terms) if (b !== a) row.set(b, (row.get(b) ?? 0) + 1);
    }
  }
  const matrix = new Map([...rows].map(([i, row]) => [i, [...row]]));
  function pools(a) {
    const f = rankFrontier(matrix.get(a) ?? [], a, counts, total, new Set([a]));
    return [
      enumerateOpen(a, matrix, counts, total, f.slice(0, 2)),
      enumerateOpen(a, matrix, counts, total, orderFrontier(f, id).slice(0, 4), (r, w) =>
        pathFactor(r.map(id), w),
      ),
    ];
  }
  for (const c of cases.filter((c) => c.cut === y)) {
    const a = byName.get(c.a),
      b = byName.get(c.c);
    const ranks = pools(a).map(
      (list) => list.slice(0, 80).findIndex((p) => p.ranks[2] === b) + 1 || null,
    );
    trials.push({ pmid: c.pmid, ranks });
  }
  if (!years.includes(y)) continue;
  const entry = { year: y, anchors: 0, hits: [0, 0], methods: [0, 0] };
  for (const a of matrix.keys()) {
    const lists = pools(a);
    if (lists.some((l) => l.length < 10)) continue;
    entry.anchors++;
    lists.forEach((list, k) => {
      for (const p of list.slice(0, 10)) {
        if (future.get(a)?.has(p.ranks[2])) entry.hits[k]++;
        if (methodCount(p.ranks.map(id))) entry.methods[k]++;
      }
    });
  }
  results.push(entry);
  console.error(entry);
}
console.log(JSON.stringify({ results, trials }, null, 2));
