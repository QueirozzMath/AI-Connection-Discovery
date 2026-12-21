import { efetch, pubmedCount } from "./pubmed.server.ts";
import { eligible, type Plan } from "./investigation/core.ts";

type Input = { a: string; b: string; c: string; cutoff: number };
const field = (t: string) => '"' + t + '"[mh:noexp]';
const stop =
  /^(humans|animals|male|female|adult|aged|middle aged|rats|mice|child|adolescent|young adult|infant|time factors|risk factors|treatment outcome|retrospective studies|follow-up studies)$/i;

export async function computeGraph({ a, b, c, cutoff }: Input) {
  const period = ' AND ("1800"[dp] : "' + cutoff + '"[dp])';
  const pair = (x: string, y: string) => field(x) + " AND " + field(y) + period;
  const direct = await pubmedCount(pair(a, c));
  const left = await pubmedCount(
    (b ? pair(a, b) : field(a) + period) + " AND hasabstract[filter]",
    30,
  );
  const right = await pubmedCount(
    (b ? pair(b, c) : field(c) + period) + " AND hasabstract[filter]",
    30,
  );
  const ids = [...new Set([...left.ids, ...right.ids])];
  const records = await efetch(ids);
  if (ids.length && !records.some((p) => ids.includes(p.pmid)))
    throw new Error("Incomplete PubMed response");
  const papers = records.filter((p) => eligible(p, cutoff) && ids.includes(p.pmid));
  const terms = new Map(papers.flatMap((p) => (p.mesh ?? []).map((t) => [t.label, t] as const)));
  const has = (p: (typeof papers)[number], label: string) => p.mesh?.some((t) => t.label === label);
  const support = (x: string, y: string, list: string[]) =>
    [
      ...new Set(
        papers.filter((p) => list.includes(p.pmid) && has(p, x) && has(p, y)).map((p) => p.pmid),
      ),
    ].slice(0, 8);
  const plans: Plan[] = [];
  for (const mid of b ? [b] : [...terms.keys()]) {
    if (mid === a || mid === c || (!b && stop.test(mid)) || mid.length > 200) continue;
    const arms = [support(a, mid, left.ids), support(mid, c, right.ids)];
    if (arms.some((x) => x.length < 2) || new Set(arms.flat()).size < 3) continue;
    plans.push({
      nodes: [a, mid, c].map((label) => ({ ...terms.get(label)!, aliases: [] })),
      arms,
    });
  }
  const strength = (p: Plan) => Math.min(...p.arms.map((x) => x.length));
  plans.sort((x, y) => strength(y) - strength(x));
  return {
    a,
    b,
    c,
    cutoff,
    direct,
    left,
    right,
    plans: plans.slice(0, 10),
    requested: ids.length,
    received: new Set(records.filter((p) => ids.includes(p.pmid)).map((p) => p.pmid)).size,
    evidence: papers.map(({ pmid, year, title, publication_types }) => ({
      pmid,
      year,
      title,
      types: publication_types ?? [],
    })),
  };
}

// Cache only public metadata. No abstracts, credentials or user sessions.
const cache = new Map<string, { until: number; data: Awaited<ReturnType<typeof computeGraph>> }>();
let running = 0;
export async function liveGraph(input: Input) {
  const key = JSON.stringify(input);
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.data;
  if (running >= 3) throw new Error("PubMed busy. Retry shortly.");
  running++;
  try {
    const data = await computeGraph(input);
    if (cache.size >= 16) cache.delete(cache.keys().next().value!);
    cache.set(key, { data, until: Date.now() + 300000 });
    return data;
  } finally {
    running--;
  }
}
