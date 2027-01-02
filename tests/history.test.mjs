import test from "node:test";
import assert from "node:assert/strict";
import { synthesis, reading } from "../src/lib/claim-audit.ts";
import audit from "../src/lib/landmarks.json" with { type: "json" };
import history from "../src/lib/history.json" with { type: "json" };
test("direct evidence stays specific to the target and counts unique papers", () => {
  const p = { target: "prediction", kind: "support", original: true, direct: true, pmid: "1" };
  assert.equal(synthesis([p, p], "prediction").state, "single");
  assert.equal(synthesis([p], "mechanism").state, "unknown");
  assert.equal(synthesis([{ ...p, crossCheck: "disputed" }], "prediction").support, 0);
  assert.equal(synthesis([p, { ...p, kind: "null", pmid: "2" }], "prediction").state, "mixed");
  assert.equal(reading({ score: 0.89, label: "entailment" }), "uncertain");
});
test("historical denominators and blinded landmark labels", () => {
  assert.equal(
    history.reduce((s, r) => s + r.hits, 0),
    audit.links.length,
  );
  assert.equal(
    history.reduce((s, r) => s + r.size, 0),
    1845,
  );
  assert.equal(audit.cases.filter((c) => c.positive).length, 4);
  assert.equal(audit.cases.filter((c) => !c.positive).length, 4);
  assert.ok(audit.cases.every((c) => c.year > c.cut && c.quote.length > 30));
});
