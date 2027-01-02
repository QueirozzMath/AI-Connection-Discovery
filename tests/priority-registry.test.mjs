import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { stamp } from "../src/lib/preregistration.ts";
import { orderFrontier, pathFactor, methodCount } from "../src/lib/candidate-priority.ts";
import { enumerateOpen } from "../src/lib/investigation/full-graph.ts";
test("MeSH instruments are deprioritized, mixed physiological and therapeutic terms preserved", () => {
  const ids = ["D011795", "D001794", "D011878", "D013821"];
  assert.deepEqual(
    orderFrontier([0, 1, 2, 3], (i) => ids[i]),
    [1, 2, 0, 3],
  );
  assert.equal(methodCount(ids), 2);
  assert.ok(pathFactor(["D001794"], [4, 4]) > pathFactor(["D001794"], [4, 20]));
});
test("adjustment can change the selected bridge before endpoint deduplication", () => {
  const ids = ["a", "D011795", "D001794", "c"];
  const rows = new Map([
    [
      0,
      [
        [1, 6],
        [2, 5],
      ],
    ],
    [1, [[3, 6]]],
    [2, [[3, 5]]],
  ]);
  const args = [0, rows, new Map(ids.map((_, i) => [i, 20])), 100, [1, 2]];
  assert.equal(enumerateOpen(...args)[0].ranks[1], 1);
  assert.equal(
    enumerateOpen(...args, (r, w) =>
      pathFactor(
        r.map((i) => ids[i]),
        w,
      ),
    )[0].ranks[1],
    2,
  );
});
test("registered version stays separate from future edits", async () => {
  const snapshot = { prediction: "original", path: ["a", "b", "c"] };
  const { sha256, ...record } = await stamp(snapshot);
  snapshot.prediction = "revision";
  snapshot.path.reverse();
  assert.equal(record.snapshot.prediction, "original");
  assert.equal(record.snapshot.path[0], "a");
  assert.equal(sha256, createHash("sha256").update(JSON.stringify(record)).digest("hex"));
  assert.notEqual(record.id, (await stamp(snapshot)).id);
});
