import { useLanguage } from "@/components/LanguageProvider";
import { createFileRoute } from "@tanstack/react-router";
import { IndexedArticleSearch } from "@/components/IndexedArticleSearch";
import { PubmedIndexSearch } from "@/components/PubmedIndexSearch";
import { useState } from "react";
import { AtlasHierarchyExplorer } from "@/components/AtlasHierarchyExplorer";
import { archiveCatalog } from "@/lib/archive-atlas";
export const Route = createFileRoute("/articles")({
  head: () => ({ meta: [{ title: "Artigos — AI Connection Discovery" }] }),
  validateSearch: (search: Record<string, unknown>) => ({ source: search['source'] === "indexed" ? "indexed" as const : search['source'] === "pubmed" ? "pubmed" as const : undefined }),
  component: ArticlesEntry,
  ssr: false,
});
function ArticlesEntry() {
  const { source } = Route.useSearch();
  if (source === "indexed") return <IndexedArticleSearch />;
  if (source === "pubmed") return <PubmedIndexSearch />;
  return <ArticlesPage />;
}
function ArticlesPage() {
  const en = useLanguage().language === "en",
    tr = (pt: string, eng: string) => (en ? eng : pt);
  const [from, setFrom] = useState(archiveCatalog.start),
    [to, setTo] = useState(archiveCatalog.end),
    [operator, setOperator] = useState<"and" | "or">("or");
  const years = Array.from({ length: archiveCatalog.end - 1940 + 1 }, (_, i) => 1940 + i),
    end = Math.max(from === 1800 ? 1939 : from, to);
  return (
    <div
      className="mx-auto flex h-full max-w-[1600px] flex-col p-3 sm:p-5"
      data-tour="article-explorer"
    >
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">{tr("Artigos", "Articles")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr(
              "Explore a árvore MeSH e consulte as publicações do corpus no PubMed.",
              "Explore the MeSH tree and browse publications in PubMed.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs">
            {tr("De", "From")}
            <select
              aria-label={tr("Ano inicial dos artigos", "Start year")}
              value={from}
              onChange={(e) => setFrom(Number(e.target.value))}
              className="mt-1 block rounded border border-border bg-background p-2"
            >
              <option value={1800}>1800–1939</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            {tr("Até", "To")}
            <select
              aria-label={tr("Ano final dos artigos", "End year")}
              value={end}
              onChange={(e) => setTo(Number(e.target.value))}
              className="mt-1 block rounded border border-border bg-background p-2"
            >
              {from === 1800 && <option value={1939}>1800–1939</option>}
              {years
                .filter((y) => y >= from)
                .map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
            </select>
          </label>
          <label className="text-xs">
            {tr("Combinar descritores", "Combine descriptors")}
            <select
              aria-label={tr("Combinar descritores", "Combine descriptors")}
              value={operator}
              onChange={(e) => setOperator(e.target.value as "or" | "and")}
              className="mt-1 block rounded border border-border bg-background p-2"
            >
              <option value="or">{tr("OU · qualquer descritor", "OR · any descriptor")}</option>
              <option value="and">{tr("E · todos os descritores", "AND · all descriptors")}</option>
            </select>
          </label>
        </div>
      </div>
      <div className="min-h-[420px] flex-1 overflow-auto rounded-xl border border-border bg-surface">
        <AtlasHierarchyExplorer start={from} end={end} operator={operator} />
      </div>
    </div>
  );
}
