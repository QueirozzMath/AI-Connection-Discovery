import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";

function read(path) {
  return JSON.parse(gunzipSync(readFileSync(path)));
}

const root = new URL("../public/data/", import.meta.url);
const overview = read(new URL("archive/mesh-overview.json.gz", root));
const vocabulary = read(new URL("mesh-vocabulary.json.gz", root));
const indexById = new Map(overview.nodes.map(([id], index) => [id, index]));
const placements = vocabulary.descriptors.flatMap(([id, , trees]) =>
  trees.map((tree) => [tree, indexById.get(Number(id.slice(1)))]),
);
const descriptorByTree = new Map(placements);
const dot = [
  'graph { graph [start=42, overlap=true, pack=6]; node [shape=point,width=.02,label=""];',
];
for (let i = 0; i < overview.nodes.length; i++) dot.push(`n${i};`);

const pairs = new Set();
const components = Int32Array.from({ length: overview.nodes.length }, (_, index) => index);
function component(index) {
  while (components[index] !== index) {
    components[index] = components[components[index]];
    index = components[index];
  }
  return index;
}
function connect(a, b) {
  if (a === b) return;
  const key = a < b ? `${a}:${b}` : `${b}:${a}`;
  if (pairs.has(key)) return;
  pairs.add(key);
  components[component(a)] = component(b);
  dot.push(`n${a} -- n${b};`);
}
// MeSH tree parent links position even descriptors without a retained co-occurrence.
// These links influence only coordinates. They are not evidence edges in the atlas.
for (const [tree, child] of placements) {
  const parent = descriptorByTree.get(tree.slice(0, tree.lastIndexOf(".")));
  if (parent !== undefined) connect(parent, child);
}
const hierarchyEdges = pairs.size;
for (const [a, b] of overview.edges) connect(a, b);
dot.push("}");

const output = execFileSync("sfdp", ["-Tplain"], {
  input: dot.join("\n"),
  encoding: "utf8",
  maxBuffer: 48 * 1024 * 1024,
});
const coordinates = Array(overview.nodes.length * 2).fill(null);
for (const match of output.matchAll(/^node n(\d+) (-?[\d.]+) (-?[\d.]+) /gm)) {
  const [, index, x, y] = match;
  coordinates[Number(index) * 2] = Number(x);
  coordinates[Number(index) * 2 + 1] = -Number(y);
}
if (coordinates.some((coordinate) => !Number.isFinite(coordinate))) {
  throw new Error("Incomplete graph layout");
}
const sizes = new Map();
for (let i = 0; i < components.length; i++) {
  const id = component(i);
  sizes.set(id, (sizes.get(id) ?? 0) + 1);
}
const [main] = [...sizes].sort((a, b) => b[1] - a[1])[0];
const connected = [],
  separated = [];
for (let i = 0; i < components.length; i++) {
  (component(i) === main ? connected : separated).push(i);
}
function fit(indices, span, offsetX, offsetY) {
  if (!indices.length) return;
  const xs = indices.map((i) => coordinates[i * 2]);
  const ys = indices.map((i) => coordinates[i * 2 + 1]);
  const left = Math.min(...xs),
    right = Math.max(...xs);
  const top = Math.min(...ys),
    bottom = Math.max(...ys);
  const scale = span / (Math.max(right - left, bottom - top) || 1);
  indices.forEach((i, j) => {
    coordinates[i * 2] = Math.round(100 * ((xs[j] - (left + right) / 2) * scale + offsetX));
    coordinates[i * 2 + 1] = Math.round(100 * ((ys[j] - (top + bottom) / 2) * scale + offsetY));
  });
}
// Keep small disconnected components legible without letting them shrink the main network.
fit(connected, 90, 0, 0);
fit(separated, 16, 42, 33);
const artifact = gzipSync(JSON.stringify({ revision: overview.revision, coordinates }));
writeFileSync(new URL("archive/mesh-layout.json.gz", root), artifact);
console.log(
  JSON.stringify({
    nodes: overview.nodes.length,
    coOccurrences: overview.edges.length,
    hierarchyEdges,
    bytes: artifact.length,
  }),
);
