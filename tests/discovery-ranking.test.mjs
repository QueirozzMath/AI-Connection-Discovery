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
        articles: [{ pmid, year: 2005, abstract: "a".repeat(90) }],
      })),
    });
  assert.ok(compareEvidence(rate("2"), rate("1")) < 0);
  assert.ok(compareEvidence(rate("1"), undefined) < 0);
  assert.ok(compareEvidence(undefined, rate("2", "pending")) < 0);
  assert.equal(placement(1, 3, false), "#2/3 · percentil 50");
  assert.equal(placement(0, 1, false), "#1/1");
});
