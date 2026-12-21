import { neighborhoodManifest } from "./mesh-neighborhood";
import { compressedJson, meshVocabulary } from "./bundled-articles";
import type { ArchivePeriod } from "./archive-atlas";
import type { MapCatalog, TemporalGraph } from "./map-api-types";

type OverviewData = {
  revision: string;
  records: number;
  nodes: [descriptor: number, records: number][];
  edges: TemporalGraph["edges"];
  categories: TemporalGraph["categories"];
};

type OverviewLayout = { revision: string; coordinates: number[] };

export async function loadAtlasPositions(revision: string, signal?: AbortSignal) {
  const query = `?revision=${encodeURIComponent(revision)}&layout=organic-drl-v1`;
  const [data, layout] = await Promise.all([
    compressedJson<OverviewData>(`/data/archive/mesh-overview.json.gz${query}`, signal),
    compressedJson<OverviewLayout>(`/data/archive/mesh-layout.json.gz${query}`, signal),
  ]);
  if (
    data.revision !== revision ||
    layout.revision !== revision ||
    layout.coordinates.length !== data.nodes.length * 2 ||
    layout.coordinates.some((value) => !Number.isFinite(value))
  )
    throw new Error("Atlas layout mismatch");
  const categories = [
    ...data.categories.filter((item) => item.id !== "V"),
    { id: "V", label: "Tipos de publicação" },
  ];
  return { ...layout, data, categories };
}

export async function loadMeshOverview(
  period: ArchivePeriod,
  catalog: MapCatalog,
  signal?: AbortSignal,
): Promise<TemporalGraph> {
  const [layout, vocabulary, degreeData, growthData] = await Promise.all([
    loadAtlasPositions(catalog.revision, signal),
    meshVocabulary(),
    compressedJson<{ revision: string; nonzeroPairs: number; degrees: [number, number][] }>(
      "/data/archive/mesh-degrees.json.gz?revision=" + encodeURIComponent(catalog.revision),
      signal,
    ),
    compressedJson<{ revision: string; earlier: [number, number, number]; later: [number, number, number]; counts: [number, number, number][] }>(
      "/data/archive/mesh-growth.json.gz?revision=" + encodeURIComponent(catalog.revision),
      signal,
    ),
  ]);
  const data = layout.data;
  if (
    data.revision !== catalog.revision ||
    data.records !== period.records ||
    vocabulary.version !== catalog.edition ||
    data.nodes.length !== vocabulary.descriptor_count
  ) {
    throw new Error("MeSH overview revision or scope mismatch");
  }
  const descriptors = new Map(
    vocabulary.descriptors.map((item) => [Number(item[0].slice(1)), item]),
  );
  if (
    degreeData.revision !== catalog.revision ||
    degreeData.nonzeroPairs !== neighborhoodManifest.nonzeroPairs ||
    degreeData.degrees.reduce((total, [, degree]) => total + degree, 0) !==
      neighborhoodManifest.nonzeroPairs * 2
  )
    throw Error("Global degree audit mismatch");
  if (growthData.revision !== catalog.revision || growthData.counts.length !== data.nodes.length ||
      growthData.earlier[0] !== 2010 || growthData.earlier[1] !== 2019 ||
      growthData.later[0] !== 2020 || growthData.later[1] !== 2027 ||
      growthData.earlier[2] <= 0 || growthData.later[2] <= 0)
    throw Error("Global growth audit mismatch");
  const growthCounts = new Map(growthData.counts.map(([id, older, recent]) => [id, [older, recent] as const]));
  if (growthCounts.size !== data.nodes.length) throw Error("Duplicate growth records");
  const degrees = new Map(degreeData.degrees);
  const categories = new Map(layout.categories.map((item) => [item.id, item]));
  const nodes = data.nodes.map(([mid, pubs], index) => {
    const descriptor = descriptors.get(mid);
    if (!descriptor) throw new Error("Unknown MeSH descriptor in overview");
    const [id, label, trees] = descriptor;
    const tree = trees[0] ?? "";
    const cat = tree[0] ?? "X";
    const counts = growthCounts.get(mid);
    if (!counts || counts.some(n => !Number.isFinite(n) || n < 0)) throw Error("Invalid growth record");
    const [older, recent] = counts;
    // Compare shares rather than raw counts: the audited windows have different lengths and totals.
    // Add half a record for zero-frequency observations; no estimate where both counts are zero.
    const growthAvailable = older + recent > 0;
    const growth = growthAvailable
      ? Math.log2(((recent + 0.5) / growthData.later[2]) / ((older + 0.5) / growthData.earlier[2]))
      : 0;
    const x = layout.coordinates[index * 2]! / 100;
    const y = layout.coordinates[index * 2 + 1]! / 100;
    if (!categories.has(cat)) categories.set(cat, { id: cat, label: cat });
    return {
      id,
      label,
      cat,
      tree,
      x,
      y,
      hx: x,
      hy: y,
      z: 0,
      pubs,
      deg: degrees.get(mid) ?? 0,
      growth,
      growthAvailable,
    };
  });
  return {
    nodes,
    edges: data.edges,
    categories: [...categories.values()],
    features: [],
    model: { type: "untrained-corpus", mean: [], std: [], coef: [], intercept: 0 },
    meta: {
      source: catalog.source,
      revision: catalog.revision,
      n_nodes: nodes.length,
      n_edges: data.edges.length,
      n_articles: data.records,
      total_concepts: nodes.length,
      node_limit: nodes.length,
      edge_limit: data.edges.length,
      period_start: period.start,
      period_end: period.end,
      cutoff_year: period.end,
      corpus_max_year: catalog.end,
      expandedOverview: true,
      exactPeriodEdges: neighborhoodManifest.nonzeroPairs,
    },
  };
}
