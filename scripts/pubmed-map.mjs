import { measure } from "../src/lib/pubmed-map.server.ts";
import { writeFileSync } from "node:fs";
const terms = [
  "Diabetes Mellitus, Type 2",
  "Obesity",
  "Hypertension",
  "Insulin Resistance",
  "Exercise",
];
const entries = [];
for (let i = 0; i < terms.length; i++) {
  for (let j = i; j < terms.length; j++) {
    const result = await measure({
      terms: i === j ? [terms[i]] : [terms[i], terms[j]],
      field: "mesh",
      from: null,
      to: null,
    });
    console.log(i, j, result.total);
    entries.push({ i, j, ...result });
  }
}
writeFileSync("src/lib/pubmed-map.json", JSON.stringify({ terms, entries }) + "\n");
