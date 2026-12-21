import { create } from "xmlbuilder2";
import type { PmcEvidence, EvidenceSource } from "./pmc-evidence.ts";
import { fetchPmcArticles } from "./pubmed.server.ts";

const LIMIT = 6;
const MAX_PASSAGE = 3400;
type Article = { pmid: string; title: string; year: number | null; mesh?: { label: string }[] };
type Resolve = (pmids: string[], signal: AbortSignal) => Promise<Map<string, string>>;
type Read = (ids: string[], signal: AbortSignal) => Promise<string>;
type ArticleMeta = { pmid: string; pmcid: string; cutoff: number };

const sensitive =
  /gain.of.function|enhanc\w*\s+(?:pathogen|virulence|transmissibility)|(?:virulence|pathogen|host.range)\s+engineering|pathogen\s+(?:dissemination|weaponization)|biological weapons/i;
const publicationSection =
  /^(?:introduction|background|(?:main )?results?|findings|discussion|(?:authors['’] )?conclusions?|limitations?|interpretation)\b/i;
const excludedSection = /materials|methods?|protocol|operational|reagent|supplement|appendix/i;
const pmcId = (value: unknown) => typeof value === "string" && /^PMC[1-9]\d{0,11}$/.test(value);

async function resolve(pmids: string[], signal: AbortSignal) {
  const params = new URLSearchParams({
    ids: pmids.join(","),
    idtype: "pmid",
    format: "json",
    tool: "ai_connection_discovery",
  });
  const email = process.env["NCBI_EMAIL"];
  if (email) params.set("email", email);
  const response = await fetch(`https://www.ncbi.nlm.nih.gov/pmc/utils/idconv/v1.0/?${params}`, {
    signal,
  });
  if (!response.ok) throw new Error("PMC ID lookup failed");
  const data = (await response.json()) as {
    records?: { pmid?: string | number; pmcid?: string }[];
  };
  if (!Array.isArray(data.records)) throw new Error("PMC ID lookup returned invalid data");
  return new Map(
    data.records.flatMap(({ pmid, pmcid }) =>
      pmids.includes(String(pmid)) && pmcid && pmcId(pmcid) ? [[String(pmid), pmcid]] : [],
    ),
  );
}

function children(root: Element, name: string): Element[] {
  return Array.from(root.childNodes).filter(
    (node): node is Element => node.nodeType === 1 && (node as Element).localName === name,
  );
}

function text(element: Element | undefined) {
  return element?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function articlePassages(body: Element) {
  const sections: string[] = [];
  const bodyParagraphs = children(body, "p").map(text).filter(Boolean);
  for (const section of children(body, "sec")) {
    const title = text(children(section, "title")[0]);
    const kind = section.getAttribute("sec-type") ?? "";
    if (
      excludedSection.test(title + " " + kind) ||
      (!publicationSection.test(title) && !publicationSection.test(kind))
    )
      continue;
    const paragraphs = Array.from(section.getElementsByTagName("p"))
      .filter((paragraph) => {
        for (
          let parent = paragraph.parentElement;
          parent && parent !== section;
          parent = parent.parentElement
        ) {
          if (
            parent.localName === "sec" &&
            excludedSection.test(
              text(children(parent, "title")[0]) + " " + (parent.getAttribute("sec-type") ?? ""),
            )
          )
            return false;
        }
        return true;
      })
      .map(text)
      .filter(Boolean);
    if (paragraphs.length) sections.push(`${title || kind}\n${paragraphs.join("\n")}`);
  }
  if (bodyParagraphs.length) sections.push(bodyParagraphs.join("\n"));
  // Keep the selection balanced across available sections within the prompt budget.
  const quota = Math.floor(MAX_PASSAGE / Math.max(1, sections.length));
  return sections
    .map((section) => section.slice(0, quota))
    .join("\n\n")
    .slice(0, MAX_PASSAGE);
}

export function parsePmcPassages(xml: string, expected: ArticleMeta[]): Map<string, string> {
  // JATS may declare its public DTD. Remove it and reject internal entities.
  const cleanXml = xml.replace(/<!DOCTYPE[^\[\]>]*>/i, "");
  if (/<!DOCTYPE|<!ENTITY/i.test(cleanXml)) throw new Error("Unexpected PMC XML declaration");
  const root = create(cleanXml).root().node;
  const doc = root as unknown as Element;
  const articles = doc.localName === "article" ? [doc] : children(doc, "article");
  const results = new Map<string, string>();
  for (const article of articles) {
    const front = children(article, "front")[0];
    const meta = front && children(front, "article-meta")[0];
    const body = children(article, "body")[0];
    if (!meta || !body) continue;
    const ids = children(meta, "article-id");
    const id = (kind: string) =>
      text(ids.find((node) => node.getAttribute("pub-id-type") === kind));
    const pmid = id("pmid");
    const rawPmc = id("pmc") || id("pmcid");
    const pmcid = /^\d+$/.test(rawPmc) ? "PMC" + rawPmc : rawPmc;
    const match = expected.find((row) => row.pmid === pmid && row.pmcid === pmcid);
    if (!match || /retract|withdraw/i.test(article.getAttribute("article-type") ?? "")) continue;
    const dates = children(meta, "pub-date");
    const years = dates
      .map((date) => Number(text(children(date, "year")[0])))
      .filter((year) => year >= 1800);
    if (!years.length || Math.min(...years) > match.cutoff) continue;
    const passages = articlePassages(body);
    if (passages.length >= 80) results.set(pmid, passages);
  }
  return results;
}

export function createPmcReader(deps: { resolve?: Resolve; read?: Read } = {}) {
  const seen = new Map<string, PmcEvidence>();
  let remaining = LIMIT;
  return async (articles: Article[], cutoff: number) => {
    const selected = [...new Map(articles.map((a) => [a.pmid, a])).values()].filter(
      (a) => !seen.has(a.pmid) && /^\d{1,10}$/.test(a.pmid) && a.year !== null && a.year <= cutoff,
    );
    const done = (a: Article, reason: NonNullable<EvidenceSource["reason"]>) =>
      seen.set(a.pmid, { source: { pmid: a.pmid, source: "abstract", reason }, passages: "" });
    const allowed = selected.filter((a) => {
      if (!sensitive.test(a.title + " " + a.mesh?.map((m) => m.label).join(" "))) return true;
      done(a, "unavailable");
      return false;
    });
    if (!remaining) allowed.forEach((a) => done(a, "budget"));
    if (remaining && allowed.length) {
      const signal = AbortSignal.timeout(11000);
      try {
        const mapping = await (deps.resolve ?? resolve)(
          allowed.map((a) => a.pmid),
          signal,
        );
        const refs = allowed.flatMap((a) => {
          const pmcid = mapping.get(a.pmid);
          if (!pmcid || !pmcId(pmcid)) {
            done(a, "unavailable");
            return [];
          }
          if (!remaining) {
            done(a, "budget");
            return [];
          }
          remaining--;
          return [{ pmid: a.pmid, pmcid, cutoff }];
        });
        for (let i = 0; i < refs.length; i += 2) {
          const chunk = refs.slice(i, i + 2);
          try {
            const xml = await (deps.read ?? fetchPmcArticles)(
              chunk.map((r) => r.pmcid),
              signal,
            );
            const passages = parsePmcPassages(xml, chunk);
            for (const ref of chunk) {
              const excerpt = passages.get(ref.pmid);
              const source: EvidenceSource = excerpt
                ? { pmid: ref.pmid, source: "pmc", pmcid: ref.pmcid }
                : { pmid: ref.pmid, source: "abstract", pmcid: ref.pmcid, reason: "unavailable" };
              seen.set(ref.pmid, { source, passages: excerpt ?? "" });
            }
          } catch {
            for (const ref of chunk)
              seen.set(ref.pmid, {
                source: {
                  pmid: ref.pmid,
                  source: "abstract",
                  pmcid: ref.pmcid,
                  reason: "retrieval",
                },
                passages: "",
              });
          }
        }
      } catch {
        allowed.forEach((a) => {
          if (!seen.has(a.pmid)) done(a, "retrieval");
        });
      }
    }
    return new Map(
      articles.flatMap(({ pmid }) => (seen.has(pmid) ? [[pmid, seen.get(pmid)!]] : [])),
    );
  };
}
