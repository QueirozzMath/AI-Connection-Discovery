import assert from "node:assert/strict";
import test from "node:test";
import { createPmcReader, parsePmcPassages } from "../src/lib/pmc-evidence.server.ts";
import { evidenceContains } from "../src/lib/pmc-evidence.ts";

const paragraph =
  "Participants in the walking program reported a modest change in self-rated mobility at the follow-up visit.";
function article(pmid, pmcid, year, body) {
  return `<article><front><article-meta><article-id pub-id-type="pmid">${pmid}</article-id><article-id pub-id-type="pmc">${pmcid.slice(3)}</article-id><pub-date><year>${year}</year></pub-date></article-meta></front>${body}</article>`;
}
const body = `<body><sec sec-type="results"><title>Main results</title><p>${paragraph}</p><sec sec-type="methods"><title>Methods</title><p>Methods were outside the selected passage.</p></sec></sec><sec><title>Methods</title><p>Protocol details outside evidence.</p></sec></body>`;
const xml = `<!DOCTYPE pmc-articleset SYSTEM "test.dtd"><pmc-articleset>${article("11", "PMC111", 2020, body)}${article("12", "PMC112", 2024, body)}${article("13", "PMC113", 2020, "")}${article("14", "PMC999", 2020, body)}</pmc-articleset>`;

test("matches both IDs and the cutoff and reads results while skipping method sections", () => {
  const output = parsePmcPassages(xml, [
    { pmid: "11", pmcid: "PMC111", cutoff: 2020 },
    { pmid: "12", pmcid: "PMC112", cutoff: 2020 },
    { pmid: "13", pmcid: "PMC113", cutoff: 2020 },
    { pmid: "14", pmcid: "PMC114", cutoff: 2020 },
  ]);
  assert.equal(output.size, 1);
  assert.ok(output.get("11").includes(paragraph));
  assert.doesNotMatch(output.get("11"), /Protocol details|Methods were/);
  assert.throws(() => parsePmcPassages('<!DOCTYPE x [<!ENTITY y "z">]><x/>', []));
});

test("no mapping, no body, and upstream failure produce distinct per-run fallback provenance", async () => {
  let requests = 0;
  const read = createPmcReader({
    resolve: async () =>
      new Map([
        ["11", "PMC111"],
        ["13", "PMC113"],
        ["15", "PMC115"],
      ]),
    read: async (ids) => {
      requests++;
      if (ids.includes("PMC115")) throw new Error("upstream failed");
      return xml;
    },
  });
  const articles = ["11", "12", "13", "15"].map((pmid) => ({
    pmid,
    title: "Walking and mobility",
    year: 2020,
  }));
  const results = await read(articles, 2020);
  assert.equal(results.get("11").source.source, "pmc");
  assert.equal(results.get("12").source.reason, "unavailable");
  assert.equal(results.get("13").passages, "");
  assert.equal(results.get("15").source.reason, "retrieval");
  assert.ok(evidenceContains(paragraph, "Abstract", results.get("11")));
  assert.ok(!evidenceContains(paragraph + " Outside the quotation", "Abstract", results.get("11")));
  await read(articles, 2020);
  assert.equal(requests, 2);
});

test("PMIDs beyond the run budget fall back, and an unlinked early paper spends no PMC request", async () => {
  const requested = [];
  const read = createPmcReader({
    resolve: async (ids) => new Map(ids.slice(1).map((id) => [id, "PMC" + id])),
    read: async (ids) => {
      requested.push(...ids);
      return "<pmc-articleset/>";
    },
  });
  const articles = Array.from({ length: 9 }, (_, i) => ({
    pmid: String(i + 1),
    title: "Exercise and mobility",
    year: 2020,
  }));
  const result = await read(articles, 2020);
  assert.equal(requested.length, 6);
  assert.equal(result.get("1").source.reason, "unavailable");
  assert.equal(result.get("8").source.reason, "budget");
});
