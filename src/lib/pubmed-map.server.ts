import { pubmedCount, efetch } from "./pubmed.server.ts";
export type WindowQuery = {
  terms: string[];
  field: "mesh" | "text";
  from: number | null;
  to: number | null;
};
export function queryString(q: WindowQuery) {
  const parts = q.terms.map(
    (s) => '"' + s + '"' + (q.field === "mesh" ? "[mh:noexp]" : "[Title/Abstract]"),
  );
  if (q.from !== null || q.to !== null)
    parts.push('("' + (q.from ?? 1000) + '"[dp] : "' + (q.to ?? 3000) + '"[dp])');
  return parts.join(" AND ");
}
type Entry = Awaited<ReturnType<typeof pubmedCount>>;
const cache = new Map<string, Entry>();
let active = 0;
export async function measure(q: WindowQuery) {
  const key = queryString(q),
    hit = cache.get(key);
  if (hit && Date.now() - Date.parse(hit.at) < 300000) return hit;
  if (active >= 4) throw Error("NCBI busy");
  active++;
  try {
    const value = await pubmedCount(key, 5);
    if (value.total > 0 && (!value.translated || value.ids.length === 0))
      throw Error("Incomplete PubMed response");
    if (cache.size >= 192) cache.delete(cache.keys().next().value!);
    cache.set(key, value);
    return value;
  } finally {
    active--;
  }
}
export async function neighbors(q: WindowQuery) {
  if (active >= 4) throw Error("NCBI busy");
  active++;
  try {
    const result = await pubmedCount(queryString(q), 40);
    const papers = await efetch(result.ids);
    const counts = new Map<string, Set<string>>();
    const seen = new Set<string>();
    for (const p of papers) {
      if (!result.ids.includes(p.pmid) || seen.has(p.pmid)) continue;
      seen.add(p.pmid);
      for (const { label } of p.mesh ?? []) {
        if (
          q.terms.includes(label) ||
          /^(Humans|Animals|Female|Male|Adult|Aged|Middle Aged)$/i.test(label)
        )
          continue;
        if (!counts.has(label)) counts.set(label, new Set());
        counts.get(label)!.add(p.pmid);
      }
    }
    if (result.total && !seen.size) throw Error("Missing PubMed records");
    return {
      received: seen.size,
      labels: [...counts.keys()]
        .sort((a, b) => counts.get(b)!.size - counts.get(a)!.size)
        .slice(0, 20),
    };
  } finally {
    active--;
  }
}
