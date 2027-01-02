import test from "node:test";
import assert from "node:assert/strict";
import { contexts, edgeFindings, meshIndex, withAliases } from "../src/lib/edge-findings.ts";
import { mergeOpen } from "../src/lib/open-text.server.ts";
const arm = withAliases(
  { from: "Exercise", to: "Mood" },
  meshIndex([["D1", "Exercise", [], ["Physical Activity"]]]),
);
const paper = (abstract) => ({ pmid: "12", year: 2005, abstract });
test("MeSH synonyms and defined acronyms are scoped to a paper", () => {
  const p = paper(
    "Physical activity (PA) was tracked in this cohort for several years. PA was associated with mood.",
  );
  assert.equal(edgeFindings({ ...arm, articles: [p] }).count, 1);
  assert.equal(contexts(arm, paper("PA was associated with mood.")).windows.length, 0);
});
test("linked sentences become candidate evidence, never automatic support", () => {
  const p = paper(
    "We measured physical activity. This exposure was associated with mood after several years.",
  );
  assert.deepEqual(contexts(arm, p).windows, [p.abstract]);
  assert.equal(edgeFindings({ ...arm, articles: [p] }).count, 0);
  assert.equal(contexts(arm, paper("We measured exercise. Mood was measured.")).windows.length, 0);
});
test("only verified open text enters the ranking and abstract stays separate", () => {
  const xml =
    '<article><front><article-meta><article-id pub-id-type="pmid">12</article-id><article-id pub-id-type="pmc">45</article-id><pub-date><year>2005</year></pub-date></article-meta></front><body><sec><title>Results</title><p>Exercise was associated with mood. Participants were assessed at baseline and after three months.</p></sec></body></article>';
  const m = { pmid: "12", pmcid: "PMC45", isOpenAccess: "Y", pubYear: "2005" };
  const p = paper("");
  for (const change of [
    { pmid: "11" },
    { pmcid: "PMC46" },
    { pubYear: "2011" },
    { isOpenAccess: "N" },
  ]) {
    mergeOpen(p, { ...m, ...change }, 2010, xml);
    assert.equal(p.body, undefined);
  }
  mergeOpen(p, m, 2010, xml);
  assert.equal(p.abstract, "");
  assert.equal(edgeFindings({ ...arm, articles: [p] }).count, 1);
});
