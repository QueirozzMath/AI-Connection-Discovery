import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { buildReportPdf } from "../src/lib/report-pdf.ts";
test("long Unicode reports paginate with linked references and valid PDF output", async () => {
  const blocks = Array.from({ length: 40 }, (_, i) => ({
    title: "Avaliação crítica " + i,
    text: "Hipótese · evidências · relação A → C · α β γ. ".repeat(50),
  }));
  blocks.push({
    title: "PMID 16116447",
    text: "Referência verificável",
    url: "https://pubmed.ncbi.nlm.nih.gov/16116447/",
  });
  const font = readFileSync("public/fonts/DejaVuSans.ttf").toString("base64");
  const pdf = await buildReportPdf(blocks, font);
  assert.ok(pdf.getNumberOfPages() > 5);
  const output = pdf.output();
  assert.match(output, /\/URI \(https:\/\/pubmed.ncbi.nlm.nih.gov\/16116447\//);
  assert.ok(output.startsWith("%PDF"));
  if (process.argv.includes("--preview"))
    writeFileSync("../../report-pdf-qa.pdf", Buffer.from(pdf.output("arraybuffer")));
});
