import type { MapCatalog, TemporalGraph } from "./map-api-types";
import rawManifest from "../../public/data/archive/manifest.json";
import earlyData from "./early-period.json";

export type ArchivePeriod = {
  start: number;
  end: number;
  records: number;
  nodes: number;
  edges: number;
  file: string;
  bytes: number;
  sha256: string;
  examplesFile: string;
  exampleRecords: number;
};
export type ArchiveAudit = {
  asOf: string;
  meshAssociations: number;
  projectionBytes: number;
  publishedBytes: number;
};
export const archiveAudit = (rawManifest as typeof rawManifest & { audit?: ArchiveAudit }).audit;
export const archiveCatalog: MapCatalog = rawManifest.catalog;
const originalPeriods: ArchivePeriod[] = rawManifest.periods;
export const archivePeriods: ArchivePeriod[] = [
  originalPeriods[0]!,
  {
    start: 1800,
    end: 1939,
    records: earlyData.records,
    nodes: earlyData.nodes.length,
    edges: earlyData.edgeCount,
    file: "1800-1939.json.gz",
    bytes: 0,
    sha256: "",
    examplesFile: "early",
    exampleRecords: 0,
  },
  ...originalPeriods.slice(1).filter((p) => p.start >= 1940),
];
export function getArchivePeriod(start?: number, end?: number): ArchivePeriod {
  if (start !== undefined && end !== undefined && start >= 1800 && end <= 1939)
    return archivePeriods[1]!;
  return archivePeriods.find((p) => p.start === start && p.end === end) ?? archivePeriods[0]!;
}
async function readArchive(file: string): Promise<unknown> {
  const revision = encodeURIComponent(archiveCatalog.revision);
  const response = await fetch(`/data/archive/${file}?revision=${revision}`);
  if (!response.ok) throw Error("Archive graph unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Some hosts transparently decompress assets. Otherwise decompress locally.
  const json =
    bytes[0] === 0x1f && bytes[1] === 0x8b
      ? await new Response(
          new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
        ).text()
      : new TextDecoder().decode(bytes);
  return JSON.parse(json);
}
export async function loadArchiveGraph(period: ArchivePeriod): Promise<TemporalGraph> {
  const graph = (await readArchive(period.file)) as TemporalGraph;
  if (
    graph.meta.revision !== archiveCatalog.revision ||
    graph.meta.period_start !== period.start ||
    graph.meta.period_end !== period.end ||
    graph.meta.n_articles !== period.records ||
    graph.nodes.length !== period.nodes ||
    graph.edges.length !== period.edges
  )
    throw Error("Archive graph mismatch");
  return graph;
}

export interface ArchiveExamples {
  revision: string;
  start: number;
  end: number;
  byConcept: Record<string, string[]>;
  articles: Record<string, [number, string | null]>;
}
export async function loadArchiveExamples(period: ArchivePeriod): Promise<ArchiveExamples> {
  if (period.examplesFile === "early") {
    const pieces = await Promise.all(
      originalPeriods
        .slice(1)
        .filter((p) => p.end <= 1939 && p.exampleRecords > 0)
        .map(loadArchiveExamples),
    );
    const result: ArchiveExamples = {
      revision: archiveCatalog.revision,
      start: 1800,
      end: 1939,
      articles: {},
      byConcept: {},
    };
    for (const part of pieces) {
      Object.assign(result.articles, part.articles);
      for (const [id, pmids] of Object.entries(part.byConcept))
        result.byConcept[id] = [...new Set([...(result.byConcept[id] ?? []), ...pmids])];
    }
    return result;
  }
  const d = (await readArchive(period.examplesFile)) as ArchiveExamples;
  if (
    d.revision !== archiveCatalog.revision ||
    d.start !== period.start ||
    d.end !== period.end ||
    Object.keys(d.articles).length !== period.exampleRecords
  )
    throw Error("Archive examples mismatch");
  return d;
}
