import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const root = new URL("../public/data/", import.meta.url);
const json = (name) => JSON.parse(readFileSync(new URL(name, root), "utf8"));
const compressed = (name) => JSON.parse(gunzipSync(readFileSync(new URL(name, root))));
test("global degree export is complete and matches the exact distinct pair audit", () => {
  const manifest = json("mesh-neighborhoods/manifest.json");
  const global = compressed("archive/mesh-degrees.json.gz");
  assert.equal(global.revision, manifest.revision);
  assert.equal(global.nonzeroPairs, manifest.nonzeroPairs);
  assert.equal(global.degrees.length, manifest.descriptorCount);
  assert.equal(new Set(global.degrees.map(([id]) => id)).size, manifest.descriptorCount);
  assert.equal(
    global.degrees.reduce((s, [, d]) => s + d, 0),
    2 * manifest.nonzeroPairs,
  );
  const degrees = new Map(global.degrees);
  for (const path of readdirSync(new URL("mesh-neighborhoods/", root)).filter((f) =>
    f.endsWith(".json.gz"),
  )) {
    const shard = compressed("mesh-neighborhoods/" + path);
    for (const [id, [, degree]] of Object.entries(shard.rows))
      assert.equal(degrees.get(Number(id)), degree);
  }
});
test("thematic layout covers every descriptor, preserves revision and improves local cohesion", () => {
  const manifest = json("mesh-neighborhoods/manifest.json");
  const atlas = compressed("archive/mesh-overview.json.gz");
  const layout = compressed("archive/mesh-layout.json.gz");
  const previous = compressed("archive/mesh-layout-drl.json.gz");
  const audit = JSON.parse(
    readFileSync(new URL("../src/lib/mesh-overview.audit.json", import.meta.url), "utf8"),
  );
  assert.equal(layout.revision, manifest.revision);
  assert.equal(previous.revision, layout.revision);
  assert.equal(layout.coordinates.length, 2 * atlas.nodes.length);
  assert.equal(previous.coordinates.length, layout.coordinates.length);
  assert.ok(layout.coordinates.every(Number.isFinite));
  assert.equal(audit.layoutMetrics.observedDirectedLinks, manifest.exportedDirectedEdges);
  assert.ok(audit.layoutMetrics.sameCategory10NNAfter > audit.layoutMetrics.sameCategory10NNBefore);
});
test("1800–1939 has exact merged records, pair counts and degrees", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../src/lib/decade-manifest.json", import.meta.url), "utf8"),
  );
  const early = compressed("decades/periods/1800-1939.json.gz");
  const embedded = JSON.parse(
    readFileSync(new URL("../src/lib/early-period.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(early, embedded);
  assert.equal(
    early.records,
    manifest.periods.filter((p) => p.end <= 1939).reduce((n, p) => n + p.records, 0),
  );
  assert.equal(early.nodes.length, 196);
  assert.equal(early.edges.length, 2666);
  assert.equal(early.edgeCount, early.edges.length);
  const degrees = new Map(),
    pairs = new Set();
  for (const [a, b, w] of early.edges) {
    assert.ok(a < b && w > 0);
    assert.ok(!pairs.has(a + ":" + b));
    pairs.add(a + ":" + b);
    degrees.set(a, (degrees.get(a) ?? 0) + 1);
    degrees.set(b, (degrees.get(b) ?? 0) + 1);
  }
  for (const [r, , d] of early.nodes) assert.equal(degrees.get(r) ?? 0, d);
});
test("global growth uses exact observed frequencies and normalizes unequal periods", () => {
  const data=compressed("archive/mesh-growth.json.gz");
  const earlier=compressed("decades/periods/2010-2019.json.gz");
  const later=compressed("decades/periods/2020-2027.json.gz");
  const vocab=compressed("mesh-vocabulary.json.gz");
  const nodes=compressed("archive/mesh-overview.json.gz").nodes;
  const descriptors=[...vocab.descriptors].sort((a,b)=>Number(a[0].slice(1))-Number(b[0].slice(1)));
  const old=new Map(earlier.nodes.map(([rank,count])=>[rank,count]));
  const recent=new Map(later.nodes.map(([rank,count])=>[rank,count]));
  assert.equal(data.revision,earlier.revision);
  assert.equal(data.revision,later.revision);
  assert.deepEqual(data.earlier,[2010,2019,earlier.records]);
  assert.deepEqual(data.later,[2020,2027,later.records]);
  assert.equal(data.counts.length,nodes.length);
  const scores=[];
  data.counts.forEach(([id,a,b],rank)=>{
    assert.equal(id,Number(descriptors[rank][0].slice(1)));
    assert.equal(a,old.get(rank)??0);
    assert.equal(b,recent.get(rank)??0);
    if(a+b>0) scores.push(Math.log2(((b+.5)/later.records)/((a+.5)/earlier.records)));
  });
  assert.equal(scores.length,30632);
  assert.ok(scores.some(x=>x<0) && scores.some(x=>x>0));
});

test("global map fetches all exact neighbors and caps only the render graph", () => {
  const source = readFileSync(new URL("../src/routes/index.tsx", import.meta.url), "utf8");
  assert.match(source, /rows\.length !== target\.deg/);
  assert.match(source, /for \(const \{ id, count \} of exact\)/);
  assert.doesNotMatch(source, /exactNeighbors\.data\.slice/);
  assert.match(source, /topVisual\(\[\.\.\.row\]/);
  assert.match(source, /topVisual\(displayGraph.edges.filter/);
  assert.match(source, /await discoverOpenPaths/);
  assert.match(source, /prefetchQuery\(neighborOptions\(target\)\)/);
});
