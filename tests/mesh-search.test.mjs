import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { searchMesh } from "../src/lib/mesh-search.ts";

const { descriptors, descriptor_count, term_count } = JSON.parse(gunzipSync(readFileSync("public/data/mesh-vocabulary.json.gz")));

test("catalog search resolves official aliases, preferred labels and IDs", () => {
  assert.equal(descriptors.length, 31110);
  assert.equal(descriptor_count, 31110);
  assert.equal(term_count, 267012);
  assert.deepEqual(searchMesh(descriptors, "Héart attack")[0].descriptor.slice(0, 2), [
    "D009203", "Myocardial Infarction",
  ]);
  assert.equal(searchMesh(descriptors, "heart attack")[0].matchedTerm, "Heart Attack");
  assert.equal(searchMesh(descriptors, "d009203")[0].score, 0);
  assert.equal(searchMesh(descriptors, "bispecific antibodies")[0].descriptor[0], "D018033");
  assert.deepEqual(searchMesh(descriptors, "   "), []);
  assert.deepEqual(searchMesh(descriptors, "no-mesh-term-zxq777"), []);
});

test("shared aliases return every matching descriptor for explicit selection", () => {
  const vocabulary = [
    ["D000001", "Alpha", [], ["Alias"]],
    ["D000002", "Beta", [], ["Alias"]],
  ];
  assert.deepEqual(searchMesh(vocabulary, "alias").map(({ descriptor, score }) => [descriptor[0], score]),
    [["D000001", 1], ["D000002", 1]]);
});
