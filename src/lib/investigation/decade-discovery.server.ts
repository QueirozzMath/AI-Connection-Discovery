import { compressedJson } from "../bundled-articles.ts";
import {
  auditedPeriods,
  decadeByStart,
  decadeDataUrl,
  decadeManifest,
  loadExactDecadeRows,
  loadPeriodSummary,
  type Decade,
  type PeriodSummary,
} from "../decade-atlas.ts";
import { archiveCatalog } from "../archive-atlas.ts";
import type { Plan } from "./core.ts";

export type DecadePathRef = { start: number; revision: string; path: [string, string, string] };

type Dictionary = { revision: string; descriptors: [id: string, label: string][] };
let dictionaryCache: Dictionary | undefined;
async function dictionary() {
  if (dictionaryCache) return dictionaryCache;
  const data = await compressedJson<Dictionary>(
    decadeDataUrl("dictionary.json.gz"), AbortSignal.timeout(10000),
  );
  if (data.revision !== decadeManifest.revision ||
      data.descriptors.length !== decadeManifest.descriptorCount)
    throw new Error("Atlas dictionary mismatch");
  return dictionaryCache = data;
}
// Only resolved, revision-checked data can be shared across requests.
const summaryCache = new Map<number, PeriodSummary>();
async function cachedSummary(period: Decade) {
  const prior = summaryCache.get(period.start);
  if (prior) return prior;
  const summary = await loadPeriodSummary(period, true, AbortSignal.timeout(15000));
  // The grouped early period embeds all edges; later periods use exact row shards.
  const compact = period.start === 1800 ? summary : { ...summary, edges: [] };
  summaryCache.set(period.start, compact);
  return compact;
}
const neighborhoodCache = new Map<string, [number, number][]>();
/** Global rows are the union of all disjoint publication-decade rows, with
 * weights summed. No missing shard is silently treated as a zero. */
export function mergeRows(parts: Iterable<Iterable<[number, number]>>) {
  const merged = new Map<number, number>();
  for (const part of parts)
    for (const [rank, count] of part) merged.set(rank, (merged.get(rank) ?? 0) + count);
  return [...merged].sort(([a], [b]) => a - b);
}

async function exactPeriod(start: number, ranks: number[]) {
  const periods =
    start === 0
      ? auditedPeriods.filter((p) => p.edges > 0)
      : [decadeByStart(start)].filter((p): p is NonNullable<typeof p> => !!p);
  if (!periods.length) throw new Error("Unknown period");
  const counts = new Map<number, number>();
  const parts = new Map(ranks.map((rank) => [rank, [] as [number, number][][]]));
  // Limit concurrent downloads and memory. Each decade has an independently audited shard.
  for (let i = 0; i < periods.length; i += 4) {
    const batch = await Promise.all(
      periods.slice(i, i + 4).map(async (period) => {
        const summary = await cachedSummary(period);
        const rows = await loadExactDecadeRows(period, summary, ranks);
        return { summary, rows };
      }),
    );
    for (const { summary, rows } of batch) {
      for (const [rank, count] of summary.nodes) counts.set(rank, (counts.get(rank) ?? 0) + count);
      for (const rank of ranks) parts.get(rank)!.push(rows.get(rank)!);
    }
  }
  return {
    revision: decadeManifest.revision,
    start: start === 0 ? archiveCatalog.start : periods[0]!.start,
    end: start === 0 ? archiveCatalog.end : periods[0]!.end,
    records: start === 0 ? archiveCatalog.articles : periods[0]!.records,
    counts,
    rows: new Map(ranks.map((rank) => [rank, mergeRows(parts.get(rank)!)])),
  };
}

export async function decadeNeighborhood(start: number, id: string) {
  const key = start + ":" + id;
  const cached = neighborhoodCache.get(key);
  if (cached) return cached;
  const vocab = await dictionary();
  const rank = vocab.descriptors.findIndex(([descriptor]) => descriptor === id);
  if (rank < 0) throw new Error("Unknown descriptor");
  const rows = (await exactPeriod(start, [rank])).rows.get(rank)!;
  if (neighborhoodCache.size >= 24) neighborhoodCache.delete(neighborhoodCache.keys().next().value!);
  neighborhoodCache.set(key, rows);
  return rows;
}

async function openPeriod(start: number, a: string, c: string) {
  if (a === c) throw new Error("Invalid endpoints");
  const vocab = await dictionary();
  const aRank = vocab.descriptors.findIndex(([id]) => id === a);
  const cRank = vocab.descriptors.findIndex(([id]) => id === c);
  if (aRank < 0 || cRank < 0) throw new Error("Unknown descriptor");
  const summary = await exactPeriod(start, [aRank, cRank]);
  const { counts, rows } = summary;
  const left = rows.get(aRank)!;
  const right = new Map(rows.get(cRank)!);
  const term = (rank: number) => {
    const [id, label] = vocab.descriptors[rank]!;
    return { id, label, aliases: [] };
  };
  const info = {
    revision: summary.revision,
    start: summary.start,
    end: summary.end,
    records: summary.records,
    from: term(aRank),
    to: term(cRank),
    directCooccurrence: right.get(aRank) ?? 0,
    endpointCounts: [counts.get(aRank) ?? 0, counts.get(cRank) ?? 0],
  };
  return { info, counts, left, right, term };
}

export async function discoverDecade(start: number, a: string, c: string) {
  const { info, counts, left, right, term } = await openPeriod(start, a, c);
  const [nA, nC] = info.endpointCounts;
  const bridges = left
    .flatMap(([rank, ab]) => {
      const bc = right.get(rank);
      if (ab < 2 || !bc || bc < 2) return [];
      const nB = counts.get(rank)!;
      const relevance = Math.min(ab / Math.sqrt(nA! * nB), bc / Math.sqrt(nC! * nB));
      const specificity = Math.log(info.records / nB);
      const reliability = -Math.expm1(-Math.min(ab, bc) / 4);
      return [{ ...term(rank), ab, bc, score: relevance * specificity * reliability }];
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        Math.min(b.ab, b.bc) - Math.min(a.ab, a.bc) ||
        a.id.localeCompare(b.id),
    );
  return { ...info, bridgeCount: bridges.length, bridges: bridges.slice(0, 12) };
}

export async function validateDecadePath(ref: DecadePathRef) {
  if (ref.revision !== decadeManifest.revision) throw new Error("Atlas revision has changed");
  const [a, b, c] = ref.path;
  const { info, counts, left, right, term } = await openPeriod(ref.start, a, c);
  const match = left.find(([rank]) => right.has(rank) && term(rank).id === b);
  if (!match || !counts.get(match[0])) throw new Error("No observed bridge for this period");
  const plan: Plan = { nodes: [info.from, term(match[0]), info.to], arms: [[], []] };
  return { ...info, plan, path: ref.path, supports: [match[1], right.get(match[0])!] };
}

/** Temporal test: observed training bridge, no training-period direct edge,
 * and direct co-indexing in a strictly later audit period. */
export async function compareDecadePair(
  start: number,
  future: number,
  a: string,
  b: string,
  c: string,
) {
  const left = decadeByStart(start),
    right = decadeByStart(future);
  if (!left || !right || right.start <= left.end || new Set([a, b, c]).size !== 3)
    throw new Error("Invalid temporal test");
  const vocab = await dictionary();
  const ranks = [a, b, c].map((id) => vocab.descriptors.findIndex(([d]) => d === id));
  if (ranks.some((i) => i < 0)) throw new Error("Unknown descriptor");
  const [ar, br, cr] = ranks as [number, number, number];
  const train = await exactPeriod(start, [ar, cr]);
  const aRow = new Map(train.rows.get(ar)!);
  const cRow = new Map(train.rows.get(cr)!);
  const ab = aRow.get(br) ?? 0,
    bc = cRow.get(br) ?? 0,
    ac = aRow.get(cr) ?? 0;
  if (ab < 2 || bc < 2 || ac > 0)
    return { ab, bc, ac, future: null, eligible: false, revision: train.revision };
  const test = await exactPeriod(future, [ar]);
  return {
    ab,
    bc,
    ac,
    future: new Map(test.rows.get(ar)!).get(cr) ?? 0,
    eligible: true,
    revision: train.revision,
  };
}
