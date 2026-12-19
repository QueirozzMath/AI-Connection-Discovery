import { pubmedCount } from "../src/lib/pubmed.server.ts";
import { writeFileSync } from "node:fs";
const counts = [];
const all = await pubmedCount("all[filter]");
if (!all.total) throw Error("Missing PubMed index");
for (const term of [
  "hasabstract[filter]",
  "medline[sb]",
  ...Array.from(
    { length: 10 },
    (_, i) => '"' + (1930 + i * 10) + '"[dp] : "' + (1939 + i * 10) + '"[dp]',
  ),
]) {
  const r = await pubmedCount(term);
  if (!r.total) throw Error(term);
  counts.push(r);
}
writeFileSync("src/lib/pubmed-coverage.json", JSON.stringify({ all, counts }, null, 2) + "\n");
