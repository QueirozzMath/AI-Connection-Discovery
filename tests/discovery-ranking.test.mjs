import test from "node:test";
import assert from "node:assert/strict";
import {
  periodsThrough,
  placement,
  compareEvidence,
  evidenceRank,
} from "../src/lib/discovery-ranking.ts";

test("2019 includes older history but excludes future periods", () => {
  const periods = [1800, 2000, 2010, 2020].map((start) => ({ start, end: start + 9, edges: 1 }));
  assert.deepEqual(periodsThrough(periods, 2010), periods.slice(0, 3));
  assert.deepEqual(periodsThrough(periods, 0), periods);
  assert.throws(() => periodsThrough(periods, 2011));
});
test("prefer distinct sources and separate missing checks from insufficient support", () => {
  const rate = (id, status = "ready") =>
    evidenceRank({
      quality: 1,
      status,
      arms: ["1", id].map((pmid) => ({
        from: "Sleep",
        to: "Mood",
        articles: [
          {
            pmid,
            year: 2005,
            abstract:
              status === "ready"
                ? "Sleep was associated with mood. " + "a".repeat(90)
                : "a".repeat(90),
          },
        ],
      })),
    });
  assert.ok(compareEvidence(rate("2"), rate("1")) < 0);
  assert.ok(compareEvidence(rate("1"), undefined) < 0);
  assert.ok(compareEvidence(undefined, rate("2", "pending")) < 0);
  assert.equal(placement(1, 3, false), "#2/3 · percentil 50");
  assert.equal(placement(0, 1, false), "#1/1");
});
import { edgeFindings } from "../src/lib/edge-findings.ts";
function screen(text, type = "Journal Article") {
  return edgeFindings({
    from: "Sleep",
    to: "Mood",
    articles: [
      {
        pmid: "1",
        year: 2010,
        abstract:
          text + " Participants were followed for two years in a large community population.",
        publication_types: [type],
      },
    ],
  });
}
test("association requires an explicit relation in the same sentence", () => {
  for (const [text, expected] of [
    ["Mood was inversely associated with sleep.", "support"],
    ["Sleep was not significantly associated with mood.", "null"],
    ["We found no association between sleep and mood.", "null"],
    ["We refuted the proposed link between sleep and mood.", "against"],
    ["Sleep was associated with mood. Sleep did not affect mood.", "mixed"],
    ["Sleep and mood were assessed.", "mention"],
    ["We tested whether sleep was associated with mood.", "mention"],
    ["Sleep may be associated with mood.", "mention"],
    ["Sleep was assessed. Mood improved.", "unclear"],
    ["Sleep was associated with sleep duration.", "unclear"],
    ["Sleep was associated with moodiness.", "unclear"],
  ]) {
    const row = screen(text).rows[0];
    assert.equal(row.verdict, expected, text);
    for (const quote of Object.values(row.excerpts)) assert.ok(text.includes(quote));
  }
});
test("study priors only apply to informative findings", () => {
  const text = "Sleep was associated with mood.";
  assert.ok(
    screen(text, "Randomized Controlled Trial").strength > screen(text, "Case Reports").strength,
  );
  assert.equal(screen("We assessed sleep and mood.", "Meta-Analysis").strength, 0);
  assert.equal(screen(text, "Retracted Publication").strength, 0);
  assert.equal(screen(text, "Editorial").strength, 0);
});
test("contrary evidence discounts a path, null less than refutation", () => {
  const rank = (text) =>
    evidenceRank({
      status: "ready",
      arms: [
        {
          from: "Sleep",
          to: "Mood",
          articles: ["Sleep was associated with mood.", text].map((t, i) => ({
            pmid: String(i),
            year: 2010,
            abstract:
              t + " Participants were followed for two years in a large community population.",
          })),
        },
      ],
    });
  const mention = rank("We studied sleep and mood.");
  const negative = rank("Sleep was not associated with mood.");
  const rebuttal = rank("We refuted the link between sleep and mood.");
  assert.ok(compareEvidence(mention, negative) < 0);
  assert.ok(compareEvidence(negative, rebuttal) < 0);
});
