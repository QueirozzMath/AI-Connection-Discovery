import { compressedJson, meshVocabulary, type MeshDescriptor } from "./bundled-articles";
import type { ArchivePeriod } from "./archive-atlas";
import type { MapCatalog, TemporalGraph } from "./map-api-types";

type OverviewData = {
  revision: string;
  records: number;
  nodes: [descriptor: number, records: number][];
  edges: TemporalGraph["edges"];
  categories: TemporalGraph["categories"];
};

/** Arrange descriptors by primary category and tree order, once per loaded overview. */
function place(descriptors: MeshDescriptor[]) {
  const categories = new Map<string, MeshDescriptor[]>();
  for (const descriptor of descriptors) {
    const category = descriptor[2][0]?.[0] ?? "X";
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category)!.push(descriptor);
  }
  const sorted = [...categories.entries()].sort(([a], [b]) => a.localeCompare(b));
  const columns = Math.ceil(Math.sqrt(sorted.length * 1.3));
  const rows = Math.ceil(sorted.length / columns);
  const coordinates = new Map<string, [number, number]>();
  sorted.forEach(([, group], index) => {
    group.sort((a, b) => (a[2][0] ?? "").localeCompare(b[2][0] ?? "") || a[0].localeCompare(b[0]));
    const cx = ((index % columns) - (columns - 1) / 2) * 215;
    const cy = (Math.floor(index / columns) - (rows - 1) / 2) * 215;
    const span = Math.min(94, 21 + Math.sqrt(group.length) * 1.4);
    group.forEach(([id], i) => {
      const angle = i * Math.PI * (3 - Math.sqrt(5));
      const radius = span * Math.sqrt((i + 0.5) / group.length);
      coordinates.set(id, [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
    });
  });
  return coordinates;
}

export async function loadMeshOverview(period: ArchivePeriod, catalog: MapCatalog, signal?: AbortSignal): Promise<TemporalGraph> {
  const [data, vocabulary] = await Promise.all([
    compressedJson<OverviewData>(`/data/archive/mesh-overview.json.gz?revision=${encodeURIComponent(catalog.revision)}`, signal),
    meshVocabulary(),
  ]);
  if (data.revision !== catalog.revision || data.records !== period.records ||
      vocabulary.version !== catalog.edition || data.nodes.length !== vocabulary.descriptor_count) {
    throw new Error("MeSH overview revision or scope mismatch");
  }
  const descriptors = new Map(vocabulary.descriptors.map((item) => [Number(item[0].slice(1)), item]));
  const positions = place(vocabulary.descriptors);
  const degrees = new Uint32Array(data.nodes.length);
  for (const [a, b] of data.edges) {
    degrees[a]!++;
    degrees[b]!++;
  }
  const categories = new Map(data.categories.map((item) => [item.id, item]));
  const nodes = data.nodes.map(([mid, pubs], index) => {
    const descriptor = descriptors.get(mid);
    if (!descriptor) throw new Error("Unknown MeSH descriptor in overview");
    const [id, label, trees] = descriptor;
    const tree = trees[0] ?? "";
    const cat = tree[0] ?? "X";
    const [x, y] = positions.get(id)!;
    if (!categories.has(cat)) categories.set(cat, { id: cat, label: cat });
    return { id, label, cat, tree, x, y, hx: x, hy: y, z: 0, pubs, deg: degrees[index]!, growth: 0, growthAvailable: false };
  });
  return {
    nodes, edges: data.edges, categories: [...categories.values()], features: [],
    model: { type: "untrained-corpus", mean: [], std: [], coef: [], intercept: 0 },
    meta: {
      source: catalog.source, revision: catalog.revision, n_nodes: nodes.length, n_edges: data.edges.length,
      n_articles: data.records, total_concepts: nodes.length, node_limit: nodes.length, edge_limit: data.edges.length,
      period_start: period.start, period_end: period.end, cutoff_year: period.end, corpus_max_year: catalog.end,
      expandedOverview: true,
    },
  };
}
