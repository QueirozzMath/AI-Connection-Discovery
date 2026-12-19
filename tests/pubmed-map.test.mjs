import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { queryString, measure } from "../src/lib/pubmed-map.server.ts";

test("initial graph contains one complete count for every node and pair", () => {
  const { terms, entries } = JSON.parse(readFileSync("src/lib/pubmed-map.json"));
  assert.equal(entries.length, (terms.length * (terms.length + 1)) / 2);
  for (let i = 0; i < terms.length; i++)
    for (let j = i; j < terms.length; j++) {
      const r = entries.find((x) => x.i === i && x.j === j);
      assert.equal(
        r.term,
        queryString({
          field: "mesh",
          from: null,
          to: null,
          terms: i === j ? [terms[i]] : [terms[i], terms[j]],
        }),
      );
      assert.ok(r.total > 0 && r.ids.length <= 5);
    }
});
test("date window, text, full weights and cache reuse", async (t) => {
  const old = global.fetch;
  t.after(() => (global.fetch = old));
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return Response.json({
      esearchresult: { count: "1320000", idlist: ["10"], querytranslation: "x" },
    });
  };
  const input = { field: "text", terms: ["alpha", "beta"], from: 2012, to: 2024 };
  assert.equal(
    queryString(input),
    '"alpha"[Title/Abstract] AND "beta"[Title/Abstract] AND ("2012"[dp] : "2024"[dp])',
  );
  assert.equal((await measure(input)).total, 1320000);
  await measure(input);
  assert.equal(calls, 1);
});
test("upstream failure cannot become an absent link", async (t) => {
  const old = global.fetch;
  t.after(() => (global.fetch = old));
  global.fetch = async () => Response.json({ error: "invalid" });
  await assert.rejects(measure({ field: "mesh", terms: ["a", "b"], from: null, to: null }));
});
