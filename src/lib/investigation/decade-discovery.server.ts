import {orderFrontier,pathFactor} from "../candidate-priority.ts";
import { periodsThrough } from "../discovery-ranking.ts";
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
import { bridgeAblation, enumerateClosed, enumerateOpen, rankFrontier, topVisual } from "./full-graph.ts";
import type { Plan } from "./core.ts";

export type DecadePathRef = { start: number; revision: string; path: string[] };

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

async function exactPeriod(start: number, ranks: number[], cumulative = false) {
  const periods = cumulative ? periodsThrough(auditedPeriods, start) :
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
    start: cumulative || start === 0 ? archiveCatalog.start : periods[0]!.start,
    end: start === 0 ? archiveCatalog.end : decadeByStart(start)!.end,
    records: start === 0 ? archiveCatalog.articles : periods.reduce((sum,p)=>sum+p.records,0),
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
  const summary = await exactPeriod(start, [aRank, cRank], true);
  const { counts, rows } = summary;
  const left = rows.get(aRank)!;
  const right = new Map(rows.get(cRank)!);
  const term = (rank: number) => {
    const [id, label] = vocab.descriptors[rank]!;
    return { id, label, aliases: [] };
  };
  const info = {
    revision: summary.revision,
    periodKey: start,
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

export async function discoverDecade(start: number, a: string, c: string, maxEdges=2, frontierOffset=0, preferredBridge?:string,focus=false) {
  const { info, counts, left, right, term } = await openPeriod(start,a,c);
  const vocab=await dictionary();
  const ar=vocab.descriptors.findIndex(([id])=>id===a), cr=vocab.descriptors.findIndex(([id])=>id===c);
  const rows=new Map([[ar,left],[cr,[...right]]]);
  const excluded=new Set([ar,cr]);
  const l=maxEdges>2?rankFrontier(left,ar,counts,info.records,excluded).slice(frontierOffset,frontierOffset+1):[];
  const r=maxEdges>2?rankFrontier([...right],cr,counts,info.records,excluded).slice(frontierOffset,frontierOffset+1):[];
  const frontier=[...new Set([...l,...r])];
  if(frontier.length){
    const data=await exactPeriod(start,frontier, true);
    for(const [rank,row] of data.rows)rows.set(rank,row);
  }
  const paths=enumerateClosed(ar,cr,rows,counts,info.records,l,r,maxEdges);
  if(focus)for(const p of paths)p.score*=pathFactor(p.ranks.map(i=>term(i).id),p.supports);
  paths.sort((x,y)=>y.score-x.score);
  const ablation=bridgeAblation(ar,cr,rows,counts,info.records);
  const short=paths.filter(p=>p.ranks.length===3), limit=maxEdges===2?40:20;
  const preferred=preferredBridge?short.find(p=>term(p.ranks[1]!).id===preferredBridge):undefined;
  const chosen=short.slice(0,limit);
  if(preferred&&!chosen.includes(preferred))chosen[chosen.length-1]=preferred;
  return {...info, bridgeCount:ablation.full, pathCount:paths.length, frontierCount:frontier.length,
    maxEdges, frontierOffset, ablation,
    paths:[...chosen,...paths.filter(p=>p.ranks.length===4).slice(0,maxEdges===3?20:10),...paths.filter(p=>p.ranks.length===5).slice(0,10)].map(p=>({id:p.ranks.map(rank=>term(rank).id).join("|"),nodes:p.ranks.map(term),supports:p.supports,score:p.score})),
  };
}

export async function discoverOpenDecade(start:number,a:string,frontierOffset=0,focus=false) {
  const vocab=await dictionary();const ar=vocab.descriptors.findIndex(([id])=>id===a);
  if(ar<0)throw new Error("Unknown descriptor");
  const base=await exactPeriod(start,[ar], true), row=base.rows.get(ar)!;
  const id=(rank:number)=>vocab.descriptors[rank]![0];
  const ranked=rankFrontier(row,ar,base.counts,base.records,new Set([ar]));
  const frontier=(focus?orderFrontier(ranked,id):ranked).slice(frontierOffset,frontierOffset+(focus?4:2));
  if(!frontier.length)return {paths:[],visualPaths:[],candidateCount:0,visualCandidateCount:0,frontierCount:0,falseNovelCount:0};
  const expanded=await exactPeriod(start,frontier, true);
  expanded.rows.set(ar,row);
  const paths=enumerateOpen(ar,expanded.rows,base.counts,base.records,frontier,focus?(r,w)=>pathFactor(r.map(id),w):undefined);
  const reduced=new Map([...expanded.rows].map(([rank,items])=>[rank,topVisual(items,x=>x[1],x=>x[0])]));
  const reducedFrontier=frontier.filter(rank=>reduced.get(ar)!.some(([n])=>n===rank));
  const visualPaths=enumerateOpen(ar,reduced,base.counts,base.records,reducedFrontier);
  const direct=new Set(row.map(([rank])=>rank));
  const serialize=(p:typeof paths[number])=>({...p,ids:p.ranks.map(rank=>vocab.descriptors[rank]![0])});
  return {candidateCount:paths.length,visualCandidateCount:visualPaths.length,frontierCount:frontier.length,
    falseNovelCount:visualPaths.filter(p=>direct.has(p.ranks[2]!)).length,
    paths:paths.slice(0,80).map(serialize),visualPaths:visualPaths.slice(0,80).map(serialize)};
}

export async function validateDecadePath(ref: DecadePathRef) {
  if(ref.revision!==decadeManifest.revision)throw new Error("Atlas revision has changed");
  if(ref.path.length<3||ref.path.length>5||new Set(ref.path).size!==ref.path.length)throw new Error("Invalid path");
  const vocab=await dictionary();
  const ranks=ref.path.map(id=>vocab.descriptors.findIndex(([d])=>d===id));
  if(ranks.some(r=>r<0))throw new Error("Unknown descriptor");
  // Every edge is checked against exact rows; include last endpoint to check A–C.
  const summary=await exactPeriod(ref.start,ranks.slice(0,-1), true);
  const supports=ranks.slice(1).map((r,i)=>new Map(summary.rows.get(ranks[i]!)!).get(r)??0);
  if(supports.some(w=>w<2))throw new Error("Path lacks two co-indexed records per arm");
  const nodes=ranks.map(r=>({id:vocab.descriptors[r]![0],label:vocab.descriptors[r]![1],aliases:[]}));
  const plan:Plan={nodes,arms:supports.map(()=>[])};
  const {start,end,revision,records}=summary;
  return {start,end,revision,records,from:nodes[0]!,to:nodes.at(-1)!,directCooccurrence:new Map(summary.rows.get(ranks[0]!)!).get(ranks.at(-1)!)??0,plan,path:ref.path,supports};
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
