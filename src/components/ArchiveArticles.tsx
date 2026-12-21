import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLanguage } from "./LanguageProvider";
import { archiveCatalog, getArchivePeriod, loadArchiveExamples } from "@/lib/archive-atlas";
import { auditedPeriods, loadPeriodSummary, sortedDescriptors } from "@/lib/decade-atlas";
import { meshVocabulary } from "@/lib/bundled-articles";
import { mapCatalog } from "@/lib/map-api.functions";
import { findPubmedArticles } from "@/lib/pubmed-search.functions";
import { ArticleMeshNetwork, MapArticles } from "./MapArticles";
import type { MapArticle } from "@/lib/map-api-types";
import { Button } from "./ui/button";

type Concept = { id: string; label: string; pubs?: number; explode?: boolean };
export function ArchiveArticles({
  start,
  end,
  concepts,
  operator = "or",
  search = "",
  auditedTotal,
  onSelect,
}: {
  start: number;
  end: number;
  concepts: Concept[];
  operator?: "and" | "or";
  search?: string;
  auditedTotal?: number;
  onSelect?: (id: string) => void;
}) {
  const en = useLanguage().language === "en";
  const tr = (pt: string, english: string) => (en ? english : pt);
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<"list" | "network">("list");
  const [distribution, setDistribution] = useState(false);
  const fmt = (n: number) => n.toLocaleString(en ? "en-US" : "pt-BR");
  const selected = concepts;
  const period = getArchivePeriod(start, end);
  const isAuditedPeriod = period.start === start && period.end === end;
  const rawSearch = search.trim();
  const exactSingle = selected.length === 1 && !selected[0]!.explode && !rawSearch;
  const global = selected.length === 0 && !rawSearch;
  const catalog = useQuery({
    queryKey: ["map-catalog"],
    queryFn: () => mapCatalog(),
    staleTime: 60000,
  });
  const exact = catalog.data?.revision === archiveCatalog.revision && exactSingle;
  const vocab = useQuery({
    queryKey: ["mesh-vocabulary-2026"],
    queryFn: meshVocabulary,
    staleTime: Infinity,
  });
  const dict = useMemo(
    () => new Map(vocab.data?.descriptors.map((m) => [m[0], m]) ?? []),
    [vocab.data],
  );
  const meshClause = selected
    .map((c) => `"${c.label.replace(/"/g, "")}"[${c.explode ? "mh" : "mh:noexp"}]`)
    .join(operator === "and" ? " AND " : " OR ");
  const searchClause = rawSearch
    ? /^\d{1,12}$/.test(rawSearch)
      ? `${rawSearch}[uid]`
      : `"${rawSearch.replace(/"/g, "")}"[ti]`
    : "";
  const term =
    [meshClause && `(${meshClause})`, searchClause].filter(Boolean).join(" AND ") ||
    `${start}:${end}[dp]`;
  const query = useQuery({
    queryKey: ["atlas-articles-detailed", start, end, term, offset],
    queryFn: () =>
      findPubmedArticles({
        data: {
          term,
          from: start,
          to: end,
          offset,
          includeMesh: true,
          sort: rawSearch ? "relevance" : "pub_date",
        },
      }),
    enabled: !catalog.isPending && !exact,
    staleTime: 300000,
    retry: 1,
  });
  const temporal = useQuery({
    queryKey: ["atlas-distribution", selected[0]?.id],
    queryFn: async () => {
      if (global)
        return auditedPeriods.map((p) => ({ start: p.start, end: p.end, count: p.records }));
      const v = await meshVocabulary();
      const rank = sortedDescriptors(v.descriptors).findIndex((m) => m[0] === selected[0]!.id);
      if (rank < 0) throw Error("Unknown descriptor");
      return Promise.all(
        auditedPeriods.map(async (p) => {
          const s = await loadPeriodSummary(p);
          return {
            start: p.start,
            end: p.end,
            count: s.nodes.find((n) => n[0] === rank)?.[1] ?? 0,
          };
        }),
      );
    },
    enabled: distribution && (global || exactSingle),
    staleTime: Infinity,
  });
  const points = (temporal.data ?? []).filter((p) => p.start >= start && p.end <= end);
  const distributionExact =
    (global || exactSingle) &&
    points.length > 0 &&
    points[0]?.start === start &&
    points.at(-1)?.end === end;
  const exactCount =
    auditedTotal ??
    (isAuditedPeriod && global
      ? period.records
      : exactSingle && isAuditedPeriod
        ? selected[0]?.pubs
        : undefined) ??
    (distributionExact ? points.reduce((sum, p) => sum + p.count, 0) : undefined);
  const max = Math.max(1, ...points.map((p) => p.count));
  const examples = useQuery({
    queryKey: ["atlas-example-titles", period.file],
    queryFn: () => loadArchiveExamples(period),
    enabled: !exact && isAuditedPeriod && (global || exactSingle) && (query.isError || !query.data),
    staleTime: Infinity,
  });
  const exampleIds = exactSingle
    ? (examples.data?.byConcept[selected[0]!.id] ?? [])
    : Object.keys(examples.data?.articles ?? {})
        .sort((a, b) => Number(b) - Number(a))
        .slice(0, 10);
  const articles: MapArticle[] = (query.data?.records ?? []).map((r) => ({
    pmid: r.pmid,
    title: r.title,
    year: Number(r.date.match(/\b(?:18|19|20)\d{2}\b/)?.[0] ?? 0),
    journal: r.journal || null,
    doi: null,
    authors: [],
    mesh: (r.mesh ?? []).map((m) => ({
      id: m.id,
      label: m.label,
      category: dict.get(m.id)?.[2]?.[0]?.[0] ?? "X",
      major: 0,
    })),
  }));
  if (exact)
    return <MapArticles start={start} end={end} meshIds={selected.map((c) => c.id)} remote />;
  return (
    <section
      className="panel space-y-3 p-3 text-sm"
      aria-label={tr("Artigos do mapa", "Map articles")}
    >
      <h2 className="font-display text-base font-semibold">
        {tr("Artigos do mapa", "Map articles")}
      </h2>
      <p className="text-muted-foreground">
        {start}–{end} ·{" "}
        {selected.length
          ? selected.length > 5
            ? selected.length + " " + tr("descritores", "descriptors")
            : selected.map((c) => c.label).join(operator === "and" ? " + " : " · ")
          : tr("associados ao período do mapa.", "associated with the map period.")}
      </p>
      <p className="text-xs text-muted-foreground">
        {tr(
          "Contagens da edição auditada quando disponíveis; títulos e MeSH consultados no PubMed ao vivo.",
          "Audited counts when available; titles and MeSH retrieved from live PubMed.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {(["list", "network"] as const).map((mode) => (
          <button
            key={mode}
            aria-pressed={view === mode}
            className="rounded border border-border px-2.5 py-1.5 aria-pressed:bg-primary/20 aria-pressed:border-primary/40 hover:bg-secondary"
            onClick={() => setView(mode)}
          >
            {mode === "list" ? tr("Lista", "List") : tr("Rede artigo–MeSH", "Article–MeSH network")}
          </button>
        ))}
      </div>
      {exactCount !== undefined && (
        <p className="font-medium">
          {fmt(exactCount)}{" "}
          {tr(
            "artigos distintos no subconjunto auditado",
            "distinct articles in the audited subset",
          )}
        </p>
      )}
      {query.data && (
        <p className={exactCount !== undefined ? "text-xs text-muted-foreground" : "font-medium"}>
          {fmt(query.data.total)} {tr("resultados no PubMed ao vivo", "results in live PubMed")}
        </p>
      )}
      <details onToggle={(e) => setDistribution(e.currentTarget.open)}>
        <summary className="cursor-pointer">
          {tr("Distribuição temporal", "Temporal distribution")}
        </summary>
        {distribution && (global || exactSingle) && temporal.isPending && (
          <p className="text-xs text-muted-foreground py-2">
            {tr("Carregando contagens auditadas…", "Loading audited counts…")}
          </p>
        )}
        {temporal.isError && (
          <button className="text-primary underline" onClick={() => void temporal.refetch()}>
            {tr("Tentar novamente", "Retry")}
          </button>
        )}
        {distributionExact ? (
          <div className="my-2 max-h-48 overflow-auto space-y-1.5">
            {points.map((p) => (
              <div
                className="grid grid-cols-[auto_1fr_auto] items-center gap-2 text-xs"
                key={p.start}
              >
                <span>
                  {p.start}–{p.end}
                </span>
                <div className="h-1.5 rounded bg-secondary">
                  <div
                    className="h-full bg-primary rounded"
                    style={{ width: `${(100 * p.count) / max}%` }}
                  />
                </div>
                <span className="tabular-nums">{fmt(p.count)}</span>
              </div>
            ))}
          </div>
        ) : (
          distribution &&
          (!temporal.isPending || (!global && !exactSingle)) && (
            <p className="text-xs text-muted-foreground py-2">
              {tr(
                "A distribuição auditada está disponível para o mapa inteiro ou um descritor, nos períodos auditados.",
                "Audited distribution is available for the whole map or one descriptor in audited periods.",
              )}
            </p>
          )
        )}
      </details>
      {(catalog.isPending || query.isPending) && (
        <p role="status" className="text-muted-foreground">
          {tr("Consultando artigos…", "Loading articles…")}
        </p>
      )}
      {query.isError && (
        <div role="alert" className="space-y-2">
          <p>
            {tr("Consulta ao PubMed indisponível no momento.", "Live PubMed search unavailable.")}
          </p>
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            {tr("Tentar novamente", "Retry")}
          </Button>
        </div>
      )}
      {query.data && (
        <>
          {view === "network" ? (
            articles.some((a) => a.mesh.length) ? (
              <ArticleMeshNetwork key={term + ":" + offset} articles={articles} />
            ) : (
              <p className="text-muted-foreground">
                {tr(
                  "Nenhuma relação MeSH recuperada para os artigos desta página.",
                  "No MeSH relationships retrieved for this page.",
                )}
              </p>
            )
          ) : (
            <ul className="space-y-4 max-h-[38rem] overflow-auto">
              {articles.map((a, i) => (
                <li key={a.pmid} className="border-t border-border pt-3">
                  <a
                    className="font-medium text-primary hover:underline"
                    href={`https://pubmed.ncbi.nlm.nih.gov/${a.pmid}/`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {a.title}
                  </a>
                  <p className="mt-1">
                    {a.year || query.data?.records[i]?.date || ""} · PMID {a.pmid}
                  </p>
                  {a.journal && <p className="text-xs text-muted-foreground">{a.journal}</p>}
                  {query.data?.records[i]?.mesh !== undefined ? (
                    <details className="mt-2">
                      <summary className="cursor-pointer">
                        {tr("MeSH associados", "Associated MeSH")} ({a.mesh.length})
                      </summary>
                      <ul className="space-y-1 pt-2">
                        {a.mesh.map((m) => (
                          <li key={m.id}>
                            {onSelect ? (
                              <button
                                className="text-primary hover:underline"
                                onClick={() => onSelect(m.id)}
                              >
                                {m.label}
                              </button>
                            ) : (
                              m.label
                            )}{" "}
                            <span className="text-xs text-muted-foreground">· {m.id}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {tr(
                        "MeSH ainda indisponíveis para este registro.",
                        "MeSH unavailable for this record.",
                      )}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!articles.length && <p>{tr("Nenhum artigo encontrado.", "No articles found.")}</p>}
          <div className="flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!offset || query.isFetching}
              onClick={() => setOffset(Math.max(0, offset - 20))}
            >
              {tr("Anterior", "Previous")}
            </Button>
            <span>{Math.floor(offset / 20) + 1}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={query.data.next === null || query.isFetching}
              onClick={() => setOffset(query.data!.next!)}
            >
              {tr("Próxima", "Next")}
            </Button>
          </div>
          {query.data.next === null && query.data.total > 10000 && (
            <p className="text-xs text-muted-foreground">
              {tr(
                "Limite de 10.000 resultados por consulta; refine o período ou descritor.",
                "10,000-result query limit; narrow the period or descriptor.",
              )}
            </p>
          )}
        </>
      )}
      {!!exampleIds.length && (query.isError || !query.data) && (
        <div className="space-y-2 border-t pt-3">
          <p className="text-xs text-muted-foreground">
            {tr(
              "Exemplos auditados (PMIDs, sem listagem completa)",
              "Audited examples (PMIDs, not the full list)",
            )}
          </p>
          {exampleIds.map((pmid) => {
            const r = examples.data?.articles[pmid];
            return r ? (
              <p key={pmid}>
                <a
                  href={`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`}
                  className="block text-primary hover:underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  {r[1] ?? "PMID " + pmid}
                </a>
                <span className="text-xs text-muted-foreground">
                  {r[0]} · PMID {pmid}
                </span>
              </p>
            ) : null;
          })}
        </div>
      )}
      <a
        className="block text-primary text-xs underline"
        href={
          "https://pubmed.ncbi.nlm.nih.gov/?term=" +
          encodeURIComponent(`(${term}) AND (${start}:${end}[dp])`)
        }
        target="_blank"
        rel="noreferrer"
      >
        {tr("Abrir busca no PubMed", "Open PubMed search")}
      </a>
    </section>
  );
}
