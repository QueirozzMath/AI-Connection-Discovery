import { parsePmcPassages } from "./pmc-evidence.server.ts";
import type { EvidenceArticle } from "./evidence";
const base = "https://www.ebi.ac.uk/europepmc/webservices/rest/";
type RecordMeta = {
  pmid: string;
  pmcid?: string;
  abstractText?: string;
  isOpenAccess?: string;
  pubYear?: string;
};
export function mergeOpen(p: EvidenceArticle, m: RecordMeta, cutoff: number, xml?: string) {
  if (p.pmid !== m.pmid || !p.year || p.year > cutoff || Number(m.pubYear) > cutoff) return;
  const alt =
    m.abstractText
      ?.replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim() ?? "";
  if (alt.length >= 80 && p.abstract.trim().length < 80) {
    p.abstract = alt.slice(0, 8000);
    p.europe = true;
  }
  if (xml && m.isOpenAccess === "Y" && m.pmcid && /^PMC\d+$/.test(m.pmcid)) {
    const body = parsePmcPassages(xml, [{ pmid: p.pmid, pmcid: m.pmcid, cutoff }]).get(p.pmid);
    if (body) {
      p.body = body;
      p.pmcid = m.pmcid;
    }
  }
}
export async function enrichOpen(papers: EvidenceArticle[], cutoff: number) {
  const ids = papers.map((p) => p.pmid).filter((id) => /^\d+$/.test(id));
  if (!ids.length) return;
  const signal = AbortSignal.timeout(6500);
  const params = new URLSearchParams({
    query: "SRC:MED AND (EXT_ID:" + ids.join(" OR EXT_ID:") + ")",
    format: "json",
    resultType: "core",
    pageSize: "25",
  });
  const res = await fetch(base + "search?" + params, { signal });
  if (!res.ok) throw Error("Europe PMC");
  const records: RecordMeta[] = (await res.json()).resultList.result;
  const work = [];
  for (const p of papers) {
    const m = records.find((x) => x.pmid === p.pmid);
    if (!m) continue;
    mergeOpen(p, m, cutoff);
    if (m.isOpenAccess === "Y" && m.pmcid && /^PMC\d+$/.test(m.pmcid)) work.push({ p, m });
  }
  await Promise.all(
    work
      .sort((a, b) => a.p.abstract.length - b.p.abstract.length)
      .slice(0, 3)
      .map(async ({ p, m }) => {
        try {
          const r = await fetch(base + m.pmcid + "/fullTextXML", { signal });
          if (!r.ok || !r.body) return;
          const reader = r.body.getReader(),
            decoder = new TextDecoder();
          let size = 0,
            xml = "";
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 3000000) {
              await reader.cancel();
              return;
            }
            xml += decoder.decode(value, { stream: true });
          }
          mergeOpen(p, m, cutoff, xml + decoder.decode());
        } catch {
          /* Keep the indexed record even when full text is unavailable. */
        }
      }),
  );
}
