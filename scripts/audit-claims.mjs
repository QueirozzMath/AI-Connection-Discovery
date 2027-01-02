import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { loadNli, inferEdges, modelId } from "../src/lib/scientific-nli.ts";
import { reading } from "../src/lib/claim-audit.ts";
import { meshIndex, withAliases } from "../src/lib/edge-findings.ts";
import { usableEvidence } from "../src/lib/evidence-quality.ts";
const read = (f) => JSON.parse(readFileSync(process.argv[2] + "/" + f + ".json"));
const { cases, papers } = read("claims"),
  run = await loadNli(process.argv[3] ?? modelId);
const index = meshIndex(
  JSON.parse(gunzipSync(readFileSync("public/data/mesh-vocabulary.json.gz"))).descriptors,
);
for (const c of cases) {
  const n = await run(c.quote, c.claim);
  c.result = reading(n);
}
const links = [];
for (const path of read("paths").filter((p) => p.hit)) {
  const articles = path.later
    .map(([, id]) => papers[id])
    .filter((p) => p && p.year > path.y && p.year <= path.y + 5 && usableEvidence(p));
  const arm = withAliases({ from: path.names[0], to: path.names[2], articles }, index);
  const checked = await inferEdges({ arms: [arm] }, run);
  links.push({
    cut: path.y,
    names: path.names,
    pmids: path.later.map(([, id]) => id),
    eligible: articles.length,
    results: checked.arms[0].articles
      .filter((p) => p.nli)
      .map((p) => ({ pmid: p.pmid, result: reading(p.nli), excerpt: p.nli.premise.slice(0, 320) })),
  });
}
console.log(JSON.stringify({ cases, links }, null, 2));
