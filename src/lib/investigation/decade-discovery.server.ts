import { compressedJson } from "../bundled-articles.ts";
import {
  decadeByStart,
  decadeDataUrl,
  decadeManifest,
  loadExactDecadeRows,
  loadPeriodSummary,
} from "../decade-atlas.ts";
import type { Plan } from "./core.ts";

export type DecadePathRef = { start: number; revision: string; path: [string, string, string] };

type Dictionary = { revision: string; descriptors: [id: string, label: string][] };
let dictionaryPending: Promise<Dictionary> | undefined;

function dictionary() {
  dictionaryPending ??= compressedJson<Dictionary>(
    decadeDataUrl("dictionary.json.gz"),
    AbortSignal.timeout(10000),
  )
    .then((data) => {
      if (
        data.revision !== decadeManifest.revision ||
        data.descriptors.length !== decadeManifest.descriptorCount
      )
        throw new Error("Atlas dictionary mismatch");
      return data;
    })
    .catch((error) => {
      dictionaryPending = undefined;
      throw error;
    });
  return dictionaryPending;
}

export async function decadeNeighborhood(start: number, id: string) {
  const period = decadeByStart(start);
  if (!period) throw new Error("Unknown period");
  const [summary, vocab] = await Promise.all([
    loadPeriodSummary(period, true, AbortSignal.timeout(10000)),
    dictionary(),
  ]);
  const rank = vocab.descriptors.findIndex(([descriptor]) => descriptor === id);
  if (rank < 0) throw new Error("Unknown descriptor");
  return (await loadExactDecadeRows(period, summary, [rank])).get(rank)!;
}

async function openPeriod(start: number, a: string, c: string) {
  const period = decadeByStart(start);
  if (!period || a === c) throw new Error("Invalid period or endpoints");
  const [summary, vocab] = await Promise.all([
    loadPeriodSummary(period, true, AbortSignal.timeout(10000)),
    dictionary(),
  ]);
  const aRank = vocab.descriptors.findIndex(([id]) => id === a);
  const cRank = vocab.descriptors.findIndex(([id]) => id === c);
  if (aRank < 0 || cRank < 0) throw new Error("Unknown descriptor");
  const counts = new Map(summary.nodes.map(([rank, count]) => [rank, count]));
  const rows = await loadExactDecadeRows(period, summary, [aRank, cRank]);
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
      if (!bc) return [];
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
