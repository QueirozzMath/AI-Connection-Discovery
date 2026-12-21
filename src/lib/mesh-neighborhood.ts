import manifest from "../../public/data/mesh-neighborhoods/manifest.json";
import { compressedJson, type MeshDescriptor } from "./bundled-articles";
import type { ScienceGraph } from "./science-data";
import { archiveCatalog } from "./archive-atlas";

export type NeighborhoodRow = [records: number, degree: number, pairs: [id: number, weight: number][]];
type NeighborhoodBucket = { revision: string; bucket: number; rows: Record<string, NeighborhoodRow> };
export const neighborhoodManifest = manifest;

export function meshNumber(id: string) {
  return Number(id.slice(1));
}

export function meshBucket(id: string) {
  return Math.floor(meshNumber(id) / manifest.bucketSize);
}

export async function loadNeighborhoodBucket(bucket: number, signal?: AbortSignal) {
  const payload = await compressedJson<NeighborhoodBucket>(
    `/data/mesh-neighborhoods/${bucket}.json.gz?revision=${encodeURIComponent(manifest.revision)}`,
    signal,
  );
  if (payload.revision !== manifest.revision || payload.revision !== archiveCatalog.revision ||
      payload.bucket !== bucket || !payload.rows) {
    throw new Error("Invalid MeSH neighborhood revision");
  }
  return payload.rows;
}

export function neighborhoodGraph(
  focus: MeshDescriptor,
  neighborhood: NeighborhoodRow,
  descriptors: Map<number, MeshDescriptor>,
): ScienceGraph {
  const [records, , pairs] = neighborhood;
  const nodes = [focus, ...pairs.map(([id]) => {
    const descriptor = descriptors.get(id);
    if (!descriptor) throw new Error("Unknown neighborhood descriptor");
    return descriptor;
  })].map(([id, label, trees], index) => {
    const angle = (index - 1) * 2 * Math.PI / pairs.length;
    const radius = index === 0 ? 0 : index % 2 ? 100 : 66;
    const x = index === 0 ? 0 : radius * Math.cos(angle);
    const y = index === 0 ? 0 : radius * Math.sin(angle);
    return {
      id, label, x, y, hx: x, hy: y, z: 0, cat: trees[0]?.[0] ?? "X", tree: trees[0] ?? "",
      pubs: index === 0 ? records : pairs[index - 1]![1],
      deg: index === 0 ? pairs.length : 1, growth: 0, growthAvailable: false,
    };
  });
  return {
    nodes,
    edges: pairs.map(([, weight], i) => [0, i + 1, weight]),
    meta: {
      source: archiveCatalog.source, n_nodes: nodes.length, n_edges: pairs.length,
      n_articles: manifest.datedRecords, cutoff_year: archiveCatalog.end, corpus_max_year: archiveCatalog.end,
    },
    categories: [...new Set(nodes.map(({ cat }) => cat))].map((id) => ({ id, label: id })),
    features: [],
    model: { type: "none", mean: [], std: [], coef: [], intercept: 0 },
  };
}

export function meshPubmedLink(...descriptors: MeshDescriptor[]) {
  const query = descriptors.map(([, label]) => `"${label}"[mh:noexp]`).join(" AND ");
  return "https://pubmed.ncbi.nlm.nih.gov/?term=" + encodeURIComponent(query);
}
