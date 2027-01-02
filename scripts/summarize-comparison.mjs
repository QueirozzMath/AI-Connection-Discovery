import { readFileSync } from "node:fs";
const [plain, focused, claims, selection] = process.argv
  .slice(2)
  .map((file) => JSON.parse(readFileSync(file)));
const original = JSON.parse(readFileSync("src/lib/history.json"));
const trials = JSON.parse(readFileSync("src/lib/landmarks.json")).cases;
const rows = original.map((r, i) => {
  for (const next of [plain[i], focused[i]])
    if (next.y !== r.y || next.hits !== r.hits || next.size !== r.size)
      throw Error("Cohort mismatch");
  return { y: r.y, sci: plain[i].metrics.hybrid, focus: focused[i].metrics.hybrid };
});
const labels = Object.fromEntries(
  claims.cases.map((c) => {
    const old = trials.find((t) => t.pmid === c.pmid);
    if (old?.quote !== c.quote || old?.claim !== c.claim || old.positive !== c.positive)
      throw Error("Claim mismatch");
    return [c.pmid, c.result];
  }),
);
console.log(JSON.stringify({ labels, rows, selection }, null, 2));
