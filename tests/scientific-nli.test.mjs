import test from "node:test";
import assert from "node:assert/strict";
import { inferEdges } from "../src/lib/scientific-nli.ts";
import { edgeFindings } from "../src/lib/edge-findings.ts";
const check = async (text, label, score = 0.98) => {
  const data = {
    arms: [
      {
        from: "Sleep",
        to: "Mood",
        articles: [
          {
            pmid: "1",
            year: 2008,
            abstract:
              text + " Participants were observed in a large cohort over a period of two years.",
          },
        ],
      },
    ],
  };
  const enhanced = await inferEdges(data, async (premise, claim) => ({
    premise,
    claim,
    label,
    score,
  }));
  assert.equal(data.arms[0].articles[0].nli, undefined);
  return edgeFindings(enhanced.arms[0]).rows[0].verdict;
};
test("NLI cannot turn null results or speculation into evidence", async () => {
  assert.equal(await check("Sleep was not associated with mood.", "entailment"), "null");
  assert.equal(await check("Sleep may influence mood.", "entailment"), "mention");
  assert.equal(await check("Sleep was associated with mood.", "contradiction"), "mixed");
  assert.equal(await check("Sleep was associated with mood.", "neutral"), "mention");
  assert.equal(await check("Sleep influences mood.", "entailment", 0.65), "mention");
  assert.equal(await check("Sleep influences mood.", "entailment"), "support");
  assert.equal(await check("Sleep and mood were unrelated.", "contradiction"), "null");
  assert.equal(await check("Sleep improved. Mood changed.", "entailment"), "unclear");
});
