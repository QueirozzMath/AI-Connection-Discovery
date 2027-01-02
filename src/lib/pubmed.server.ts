import {
  pubmedTerm,
  PUBMED_PAGE_SIZE,
  PUBMED_SEARCH_WINDOW,
  type PubmedSearchInput,
  type PubmedSearchPage,
} from "./pubmed-search.ts";

// Reserve request start times, never promises owned by another Worker request.
let nextRequestAt = 0;
async function reserveNcbi(signal?: AbortSignal, retryAfter = 0) {
  signal?.throwIfAborted();
  const now = Date.now();
  const at = Math.max(now + retryAfter, nextRequestAt);
  if (at - now > 12000)
    throw new Error("PubMed está ocupado. Tente novamente em alguns instantes.");
  nextRequestAt = at + 350;
  if (at > now) await new Promise<void>((resolve) => setTimeout(resolve, at - now));
  signal?.throwIfAborted();
}
async function ncbiFetch(url: string, signal?: AbortSignal) {
  const requestSignal = () =>
    signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000);
  await reserveNcbi(signal);
  const response = await fetch(url, { signal: requestSignal() });
  if (response.status === 429 || response.status >= 500) {
    const header = response.headers.get("retry-after");
    const wait =
      header && /^\d+$/.test(header)
        ? Number(header) * 1000
        : header
          ? Date.parse(header) - Date.now()
          : 1100;
    await response.body?.cancel();
    await reserveNcbi(signal, Math.max(1100, Number.isFinite(wait) ? wait : 1100));
    return fetch(url, { signal: requestSignal() });
  }
  return response;
}
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

export interface PubmedArticle {
  onlineYear?: number;
  pmid: string;
  year: number | null;
  title: string;
  abstract: string;
  mesh?: { id: string; label: string }[];
  publication_types?: string[];
}

function withKey(params: Record<string, string>) {
  const key = process.env["NCBI_API_KEY"];
  const p = new URLSearchParams({ ...params, tool: "ai_connection_discovery" });
  if (process.env["NCBI_EMAIL"]) p.set("email", process.env["NCBI_EMAIL"]!);
  if (key) p.set("api_key", key);
  return p.toString();
}

/** PMC XML is retrieved in the same rate-limited queue as PubMed evidence. */
export async function fetchPmcArticles(ids: string[], signal: AbortSignal): Promise<string> {
  if (ids.length === 0 || ids.length > 2 || ids.some((id) => !/^PMC[1-9]\d{0,11}$/.test(id))) {
    throw new Error("Invalid PMC identifiers");
  }
  const response = await ncbiFetch(
    `${EUTILS}/efetch.fcgi?${withKey({
      db: "pmc",
      id: ids.map((id) => id.slice(3)).join(","),
      retmode: "xml",
    })}`,
    signal,
  );
  if (!response.ok || !response.body) throw new Error(`PMC efetch failed (${response.status})`);
  const reader = response.body.getReader();
  const limit = 3 * 1024 * 1024;
  const decoder = new TextDecoder();
  let xml = "";
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) throw new Error("PMC XML exceeds response budget");
      xml += decoder.decode(chunk.value, { stream: true });
    }
    return xml + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function esearch(term: string, retmax = 20): Promise<string[]> {
  const url = `${EUTILS}/esearch.fcgi?${withKey({
    db: "pubmed",
    term,
    retmax: String(retmax),
    retmode: "json",
    sort: "relevance",
  })}`;
  const res = await ncbiFetch(url);
  if (!res.ok) throw new Error(`PubMed esearch falhou (${res.status})`);
  const json = (await res.json()) as { esearchresult?: { idlist?: string[] } };
  if (!json.esearchresult?.idlist) throw new Error("Resposta inválida do PubMed.");
  return json.esearchresult.idlist;
}

export function decodeXmlText(text: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (original, entity: string) => {
    if (!entity.startsWith("#")) return named[entity.toLowerCase()] ?? original;
    const n =
      entity[1]?.toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
      ? String.fromCodePoint(n)
      : original;
  });
}
function tagText(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  if (!m) return "";
  return decodeXmlText(
    m[1]!
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

export async function efetch(pmids: string[]): Promise<PubmedArticle[]> {
  if (!pmids.length) return [];
  const url = `${EUTILS}/efetch.fcgi?${withKey({
    db: "pubmed",
    id: pmids.join(","),
    retmode: "xml",
  })}`;
  const res = await ncbiFetch(url);
  if (!res.ok) throw new Error(`PubMed efetch falhou (${res.status})`);
  const xml = await res.text();
  const chunks = xml.split("<PubmedArticle>").slice(1);
  return chunks.map((c) => {
    const pubDate = c.match(/<PubDate>([\s\S]*?)<\/PubDate>/)?.[1] ?? "";
    const yearRaw =
      tagText(pubDate, "Year") ||
      tagText(pubDate, "MedlineDate").match(/\b(?:18|19|20)\d{2}\b/)?.[0];
    const online = c.match(
      /<ArticleDate[^>]*DateType="Electronic"[^>]*>\s*<Year>(\d{4})<\/Year>/,
    )?.[1];
    return {
      pmid: tagText(c, "PMID"),
      ...(online ? { onlineYear: Number(online) } : {}),
      year: yearRaw ? Number(yearRaw) : null,
      title: tagText(c, "ArticleTitle"),
      abstract: (() => {
        const abstract = c.match(/<Abstract(?:\s[^>]*)?>([\s\S]*?)<\/Abstract>/)?.[1] ?? "";
        const parts = [...abstract.matchAll(/<AbstractText\b([^>]*)>([\s\S]*?)<\/AbstractText>/g)];
        return (
          parts.length
            ? parts
                .map((m) => {
                  const label = m[1]?.match(/\bLabel="([^"]*)"/)?.[1];
                  const text = decodeXmlText(
                    m[2]!
                      .replace(/<[^>]+>/g, "")
                      .replace(/\s+/g, " ")
                      .trim(),
                  );
                  return (label ? decodeXmlText(label) + ": " : "") + text;
                })
                .join("\n")
            : tagText(c, "Abstract")
        ).slice(0, 8000);
      })(),
      publication_types: [
        ...c.matchAll(/<PublicationType\b[^>]*>([\s\S]*?)<\/PublicationType>/g),
      ].map((m) => decodeXmlText(m[1]!.replace(/<[^>]+>/g, "").trim())),
      mesh: [
        ...c.matchAll(/<DescriptorName\b[^>]*UI="([^"]+)"[^>]*>([\s\S]*?)<\/DescriptorName>/g),
      ].map((m) => ({ id: m[1]!, label: decodeXmlText(m[2]!.replace(/<[^>]+>/g, "")) })),
    };
  });
}

/** Artigos de um conceito publicados ate o ano de corte (visao do agente). */
export async function conceptArticles(term: string, cutoffYear: number, n = 8) {
  const q = `"${term}"[MeSH Terms] AND ("1800"[dp] : "${cutoffYear}"[dp])`;
  const ids = await esearch(q, n);
  return efetch(ids);
}

/** Evidence for one arm of Swanson's chain, restricted to the cutoff. */
export async function bridgeArticles(a: string, b: string, cutoffYear: number, n = 4) {
  const quote = (term: string) => term.replace(/["\\]/g, " ");
  const query = `"${quote(a)}"[MeSH Terms] AND "${quote(b)}"[MeSH Terms] AND ("1800"[dp] : "${cutoffYear}"[dp])`;
  return efetch(await esearch(query, n));
}

/** Artigos que citam A e C juntos apos o corte (evidencia de confirmacao). */
export async function coOccurrenceArticles(
  a: string,
  c: string,
  cutoffYear: number,
  n = 12,
): Promise<PubmedArticle[]> {
  const clean = (term: string) => term.replace(/["\\\[\]()]/g, " ").trim();
  const q = `"${clean(a)}"[MeSH Terms] AND "${clean(c)}"[MeSH Terms] AND ("${cutoffYear + 1}"[dp] : "3000"[dp])`;
  const ids = await esearch(q, n);
  return efetch(ids);
}

/** Page the live NLM index independently of the graph snapshot and experimental cutoffs. */
export async function searchPubmedIndex(input: PubmedSearchInput): Promise<PubmedSearchPage> {
  const term = pubmedTerm(input);
  const search = await ncbiFetch(
    `${EUTILS}/esearch.fcgi?${withKey({
      db: "pubmed",
      term,
      retstart: String(input.offset),
      retmax: String(PUBMED_PAGE_SIZE),
      retmode: "json",
      sort: input.sort ?? "relevance",
    })}`,
  );
  if (!search.ok) throw new Error(`PubMed ESearch HTTP ${search.status}`);
  const { esearchresult } = (await search.json()) as {
    esearchresult?: {
      count?: string;
      idlist?: unknown[];
      ERROR?: string;
      errorlist?: { fieldsnotfound?: string[] };
    };
  };
  if (
    !esearchresult ||
    esearchresult.ERROR ||
    esearchresult.errorlist?.fieldsnotfound?.length ||
    !/^\d+$/.test(esearchresult.count ?? "") ||
    !Array.isArray(esearchresult.idlist) ||
    esearchresult.idlist.length > PUBMED_PAGE_SIZE ||
    !esearchresult.idlist.every((id) => typeof id === "string" && /^\d+$/.test(id))
  )
    throw new Error("Invalid response or unrecognized query field in PubMed.");
  const ids = esearchresult.idlist as string[];
  const total = Number(esearchresult.count);
  const end = input.offset + ids.length;
  const next =
    ids.length === PUBMED_PAGE_SIZE && end < Math.min(total, PUBMED_SEARCH_WINDOW) ? end : null;
  const page: PubmedSearchPage = {
    term,
    total,
    offset: input.offset,
    next,
    records: [],
    retrievedAt: new Date().toISOString(),
  };
  if (!ids.length) return page;
  const summary = await ncbiFetch(
    `${EUTILS}/esummary.fcgi?${withKey({
      db: "pubmed",
      id: ids.join(","),
      retmode: "json",
    })}`,
  );
  if (!summary.ok) throw new Error(`PubMed ESummary HTTP ${summary.status}`);
  type Entry = {
    uid?: string;
    title?: string;
    fulljournalname?: string;
    source?: string;
    pubdate?: string;
    error?: string;
  };
  const { result } = (await summary.json()) as { result?: Record<string, Entry | undefined> };
  if (!result || !Array.isArray(result["uids"])) throw new Error("Invalid PubMed summary.");
  for (const pmid of new Set(ids)) {
    const item = result[pmid];
    // Deleted records may disappear between ESearch and ESummary.
    if (!item || item.error) continue;
    if (item.uid !== pmid) throw new Error("Invalid PubMed identifier in summary.");
    page.records.push({
      pmid,
      title: item.title?.replace(/<[^>]+>/g, "") || `PMID ${pmid}`,
      journal: item.fulljournalname || item.source || "",
      date: item.pubdate || "",
    });
  }
  if (input.includeMesh) {
    try {
      const papers = await efetch(ids);
      const byId = new Map(papers.map((p) => [p.pmid, p]));
      page.records = page.records.map((record) => {
        const paper = byId.get(record.pmid);
        return paper ? { ...record, mesh: paper.mesh ?? [] } : record;
      });
      page.meshStatus = "available";
    } catch {
      page.meshStatus = "unavailable";
    }
  }
  return page;
}

/** Counts cover the whole matching set. Only the bounded ID sample is materialized. */
export async function pubmedCount(term: string, limit = 0) {
  const response = await ncbiFetch(
    EUTILS +
      "/esearch.fcgi?" +
      withKey({
        db: "pubmed",
        term,
        retmax: String(limit),
        retmode: "json",
        sort: "relevance",
      }),
  );
  if (!response.ok) throw new Error("NCBI HTTP " + response.status);
  const r = (
    (await response.json()) as {
      esearchresult?: {
        count: string;
        idlist: string[];
        errorlist?: { phrasesnotfound?: string[]; fieldsnotfound?: string[] };
        querytranslation: string;
        warninglist?: { quotedphrasesnotfound?: string[] };
      };
    }
  ).esearchresult;
  if (
    !r ||
    !/^\d+$/.test(r.count) ||
    !Array.isArray(r.idlist) ||
    r.errorlist?.fieldsnotfound?.length ||
    r.warninglist?.quotedphrasesnotfound?.length ||
    !r.idlist.every((id) => /^\d+$/.test(id)) ||
    r.idlist.length > limit
  )
    throw new Error("Invalid NCBI query or response");
  return {
    term,
    total: Number(r.count),
    ids: r.idlist,
    translated: r.querytranslation,
    at: new Date().toISOString(),
  };
}
