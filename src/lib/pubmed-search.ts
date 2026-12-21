/** Limits enforced by PubMed's ESearch interface for the current matching set. */
export const PUBMED_PAGE_SIZE = 20;
export const PUBMED_SEARCH_WINDOW = 10_000;

export interface PubmedSearchInput {
  term: string;
  offset: number;
  from?: number | undefined;
  to?: number | undefined;
  includeMesh?: boolean | undefined;
  sort?: "relevance" | "pub_date" | undefined;
}
export interface PubmedSearchPage {
  term: string;
  total: number;
  offset: number;
  next: number | null;
  records: {
    pmid: string;
    title: string;
    journal: string;
    date: string;
    mesh?: { id: string; label: string }[];
  }[];
  meshStatus?: "available" | "unavailable";
  retrievedAt: string;
}

export function pubmedTerm({ term, from, to, offset }: PubmedSearchInput): string {
  const trimmed = term.trim();
  if (!trimmed || trimmed.length > 1600) throw new Error("Invalid PubMed search term.");
  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset >= PUBMED_SEARCH_WINDOW ||
    offset % PUBMED_PAGE_SIZE !== 0
  )
    throw new Error("Invalid PubMed page.");
  for (const year of [from, to]) {
    if (year !== undefined && (!Number.isInteger(year) || year < 1000 || year > 3000))
      throw new Error("Invalid publication year.");
  }
  if (from !== undefined && to !== undefined && from > to) throw new Error("Invalid date range.");
  if (from === undefined && to === undefined) return trimmed;
  return `(${trimmed}) AND ("${from ?? 1000}"[dp] : "${to ?? 3000}"[dp])`;
}
