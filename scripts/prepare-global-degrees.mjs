import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
const root = "public/data/mesh-neighborhoods/";
const audit = JSON.parse(readFileSync(root + "manifest.json"));
const rows = new Map();
for (const file of readdirSync(root).filter((f) => f.endsWith(".json.gz"))) {
  const shard = JSON.parse(gunzipSync(readFileSync(root + file)));
  if (shard.revision !== audit.revision) throw Error("Shard revision mismatch");
  for (const [id, [, degree]] of Object.entries(shard.rows)) {
    if (rows.has(Number(id))) throw Error("Duplicate descriptor");
    rows.set(Number(id), degree);
  }
}
if ([...rows.values()].reduce((a, b) => a + b, 0) !== 2 * audit.nonzeroPairs)
  throw Error("Global degree audit mismatch");
writeFileSync(
  "public/data/archive/mesh-degrees.json.gz",
  gzipSync(
    JSON.stringify({
      revision: audit.revision,
      nonzeroPairs: audit.nonzeroPairs,
      degrees: [...rows].sort(([a], [b]) => a - b),
    }),
  ),
);
