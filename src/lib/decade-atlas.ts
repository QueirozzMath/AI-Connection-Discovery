import dataManifest from "./decade-manifest.json";
import earlyPeriodData from "./early-period.json";
import { archiveCatalog } from "./archive-atlas.ts";
import { compressedJson, meshVocabulary } from "./bundled-articles.ts";
import type { TemporalGraph } from "./map-api-types.ts";
import { loadAtlasPositions } from "./mesh-overview.ts";

export const decadeManifest = dataManifest;
export type Decade = (typeof decadeManifest.periods)[number];
export type PeriodSummary = {
  revision: string;
  start: number;
  end: number;
  records: number;
  edgeCount: number;
  nodes: [rank: number, frequency: number, degree: number][];
  edges: [a: number, b: number, frequency: number][];
  buckets: number[];
};
export type DecadePair = [rank: number, count: number];

export const earlyPeriod: Decade = {
  start: 1800,
  end: 1939,
  records: earlyPeriodData.records,
  nodes: earlyPeriodData.nodes.length,
  edges: earlyPeriodData.edgeCount,
  previewEdges: earlyPeriodData.edges.length,
  bytes: 0,
  sha256: "",
  rowBytes: 0,
};
export const auditedPeriods = [
  earlyPeriod,
  ...decadeManifest.periods.filter((p) => p.start >= 1940),
];
export function decadeByStart(start: number) {
  if (start === 1800) return earlyPeriod;
  return decadeManifest.periods.find((period) => period.start === start);
}

export function decadeFile(period: Decade) {
  return `${period.start}-${period.end}`;
}

export function decadeDataUrl(path: string) {
  return `https://raw.githubusercontent.com/QueirozzMath/AI-Connection-Discovery/${decadeManifest.sourceCommit}/${path}`;
}

export function sortedDescriptors<T extends [id: string, ...unknown[]]>(descriptors: T[]) {
  return [...descriptors].sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)));
}

export async function loadPeriodSummary(period: Decade, remote = false, signal?: AbortSignal) {
  if (period.start === 1800 && period.end === 1939)
    return earlyPeriodData as unknown as PeriodSummary;
  const path = `periods/${decadeFile(period)}.json.gz`;
  const url = remote
    ? decadeDataUrl(path)
    : `/data/decades/${path}?revision=${decadeManifest.sourceCommit}`;
  const result = await compressedJson<PeriodSummary>(url, signal);
  if (
    result.revision !== decadeManifest.revision ||
    result.revision !== archiveCatalog.revision ||
    result.start !== period.start ||
    result.end !== period.end ||
    result.records !== period.records ||
    result.nodes.length !== period.nodes ||
    result.edgeCount !== period.edges ||
    result.edges.length !== period.previewEdges
  )
    throw new Error("Period data revision mismatch");
  return result;
}

export async function loadDecadeGraph(
  period: Decade,
  signal?: AbortSignal,
): Promise<TemporalGraph> {
  const [summary, vocab, layout] = await Promise.all([
    loadPeriodSummary(period, false, signal),
    meshVocabulary(),
    loadAtlasPositions(archiveCatalog.revision, signal),
  ]);
  const descriptors = sortedDescriptors(vocab.descriptors);
  const byRank = new Map(summary.nodes.map(([rank], index) => [rank, index]));
  const layoutIndex = new Map(layout.data.nodes.map(([id], i) => [id, i]));
  const nodes = summary.nodes.map(([rank, pubs, deg]) => {
    const [id, label, trees] = descriptors[rank]!;
    const tree = trees[0] ?? "";
    const position = layoutIndex.get(Number(id.slice(1)));
    if (position === undefined) throw Error("Descriptor missing atlas position");
    const x = layout.coordinates[position * 2]! / 100;
    const y = layout.coordinates[position * 2 + 1]! / 100;
    return {
      id,
      label,
      cat: tree[0] ?? "X",
      tree,
      x,
      y,
      hx: x,
      hy: y,
      z: 0,
      pubs,
      deg,
      growth: 0,
      growthAvailable: false,
    };
  });
  const edges: TemporalGraph["edges"] = summary.edges.map(([a, b, weight]) => [
    byRank.get(a)!,
    byRank.get(b)!,
    weight,
  ]);
  return {
    nodes,
    edges,
    categories: layout.categories,
    features: [],
    model: { type: "untrained-corpus", mean: [], std: [], coef: [], intercept: 0 },
    meta: {
      source: archiveCatalog.source,
      revision: summary.revision,
      n_articles: period.records,
      n_nodes: nodes.length,
      n_edges: edges.length,
      total_concepts: nodes.length,
      node_limit: nodes.length,
      edge_limit: edges.length,
      period_start: period.start,
      period_end: period.end,
      cutoff_year: period.end,
      corpus_max_year: archiveCatalog.end,
      expandedOverview: true,
      exactPeriodEdges: summary.edgeCount,
    },
  };
}

export async function loadExactDecadeRows(
  period: Decade,
  summary: PeriodSummary,
  ranks: number[],
  signal?: AbortSignal,
): Promise<Map<number, DecadePair[]>> {
  if (period.start === 1800 && period.end === 1939) {
    const rows = new Map<number, DecadePair[]>(ranks.map((rank) => [rank, []]));
    for (const [a, b, w] of summary.edges) {
      rows.get(a)?.push([b, w]);
      rows.get(b)?.push([a, w]);
    }
    return rows;
  }
  const degrees = new Map(summary.nodes.map(([rank, , degree]) => [rank, degree]));
  const result = new Map<number, DecadePair[]>();
  const grouped = new Map<number, Set<number>>();
  for (const rank of ranks) {
    if (!Number.isInteger(rank) || rank < 0 || rank >= decadeManifest.descriptorCount)
      throw new Error("Unknown descriptor rank");
    if (!degrees.get(rank)) {
      result.set(rank, []);
      continue;
    }
    const bucket = Math.floor(rank / decadeManifest.bucketSize);
    if (!summary.buckets.includes(bucket)) throw new Error("Missing nonempty neighborhood shard");
    const group = grouped.get(bucket) ?? new Set<number>();
    group.add(rank);
    grouped.set(bucket, group);
  }
  await Promise.all(
    [...grouped].map(async ([bucket, wanted]) => {
      const url = decadeDataUrl(`rows/${decadeFile(period)}/${bucket}.bin.gz`);
      const response = await fetch(url, { signal: signal ?? AbortSignal.timeout(10000) });
      if (!response.ok || !response.body) throw new Error("Exact neighborhood unavailable");
      const raw = new Uint8Array(await response.arrayBuffer());
      const data =
        raw[0] === 0x1f && raw[1] === 0x8b
          ? new Uint8Array(
              await new Response(
                new Response(raw).body!.pipeThrough(new DecompressionStream("gzip")),
              ).arrayBuffer(),
            )
          : raw;
      const header = `MESH1:${summary.revision}:${decadeFile(period)}:`;
      for (let i = 0; i < header.length; i++) {
        if (data[i] !== header.charCodeAt(i))
          throw new Error("Wrong neighborhood revision or period");
      }
      let offset = header.length;
      const read = () => {
        let value = 0;
        for (let shift = 0; shift <= 28; shift += 7) {
          const byte = data[offset++];
          if (byte === undefined) break;
          value += (byte & 127) * 2 ** shift;
          if (byte < 128) return value;
        }
        throw new Error("Invalid neighborhood encoding");
      };
      const start = read();
      const end = read();
      if (
        start !== bucket * decadeManifest.bucketSize ||
        end !== Math.min(start + decadeManifest.bucketSize, decadeManifest.descriptorCount)
      )
        throw new Error("Wrong neighborhood bucket");
      for (let rank = start; rank < end; rank++) {
        const num = read();
        if (num !== (degrees.get(rank) ?? 0)) throw new Error("Incomplete neighborhood row");
        const pairs: DecadePair[] | undefined = wanted.has(rank) ? [] : undefined;
        let neighbor = -1;
        for (let i = 0; i < num; i++) {
          const step = read();
          neighbor += step;
          if (!step || neighbor >= decadeManifest.descriptorCount || neighbor === rank)
            throw new Error("Invalid neighbor rank");
          pairs?.push([neighbor, 0]);
        }
        for (let i = 0; i < num; i++) {
          const weight = read();
          if (!weight || weight > summary.records) throw new Error("Invalid co-occurrence count");
          if (pairs) pairs[i]![1] = weight;
        }
        if (pairs) result.set(rank, pairs);
      }
      if (offset !== data.length) throw new Error("Unexpected neighborhood body");
    }),
  );
  return result;
}
