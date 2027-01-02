import { efetch, esearch } from "./pubmed.server.ts";
import { usableEvidence } from "./evidence-quality.ts";

export async function laterLiterature(input: {
  a: string;
  c: string;
  cutoffYear: number;
  searchTerms: string[];
}) {
  const now = new Date();
  const through = now.toISOString().slice(0, 10);
  const year = now.getUTCFullYear();
  const queries: { query: string; retrieved: number | null }[] = [];
  if (input.cutoffYear >= year)
    return { status: "no_window" as const, through, queries, articles: [] };
  const clean = (s: string) => s.replace(/[^\p{L}\p{N} -]/gu, " ").trim();
  const term = (s: string) => `("${clean(s)}"[MeSH Terms] OR "${clean(s)}"[Title/Abstract])`;
  const a = term(input.a),
    c = term(input.c);
  const focus = input.searchTerms
    .map(clean)
    .filter(Boolean)
    .slice(0, 4)
    .map((s) => `"${s}"[Title/Abstract]`)
    .join(" OR ");
  const date = `("${input.cutoffYear + 1}/01/01"[dp] : "${through.replaceAll("-", "/")}"[dp])`;
  const strategies = [`${a} AND ${c}`, ...(focus ? [`(${a} OR ${c}) AND (${focus})`] : [])];
  const batches = await Promise.allSettled(strategies.map((s) => esearch(`${s} AND ${date}`, 10)));
  const ids = new Set<string>();
  batches.forEach((batch, index) => {
    queries.push({
      query: `${strategies[index]} AND ${date}`,
      retrieved: batch.status === "fulfilled" ? batch.value.length : null,
    });
    if (batch.status === "fulfilled") batch.value.forEach((id) => ids.add(id));
  });
  const status: "unavailable" | "partial" | "searched" = batches.every(
    (b) => b.status === "rejected",
  )
    ? "unavailable"
    : batches.some((b) => b.status === "rejected")
      ? "partial"
      : "searched";
  try {
    const articles = (await efetch([...ids])).filter(
      (a) =>
        ids.has(a.pmid) &&
        a.year !== null &&
        a.year > input.cutoffYear &&
        (a.onlineYear ?? a.year) > input.cutoffYear &&
        a.year <= year &&
        usableEvidence(a),
    );
    return { status, through, queries, articles };
  } catch {
    return { status: "unavailable" as const, through, queries, articles: [] };
  }
}
