import { useDeferredValue, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Search } from "lucide-react";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";
import { ScienceMap } from "./ScienceMap";
import { Button } from "./ui/button";
import { meshVocabulary } from "../lib/bundled-articles";
import { searchMesh } from "../lib/mesh-search";
import {
  loadNeighborhoodBucket, meshBucket, meshNumber, meshPubmedLink, neighborhoodGraph, neighborhoodManifest,
} from "../lib/mesh-neighborhood";

const PAGE_SIZE = 12;
const panel = "rounded-xl border border-border bg-card p-4";

export function MeshNeighborhoodMap({ id, onSelect }: { id: string | undefined; onSelect: (id: string) => void }) {
  const english = useLanguage().language === "en";
  const t = (pt: string, en: string) => english ? en : pt;
  const number = (value: number) => value.toLocaleString(english ? "en-US" : "pt-BR");
  const { theme, accent } = useTheme();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const deferredQuery = useDeferredValue(query);
  const vocab = useQuery({ queryKey: ["mesh-vocabulary"], queryFn: meshVocabulary, staleTime: Infinity });
  const descriptors = useMemo(
    () => new Map(vocab.data?.descriptors.map((descriptor) => [meshNumber(descriptor[0]), descriptor])),
    [vocab.data],
  );
  const matches = useMemo(
    () => vocab.data ? searchMesh(vocab.data.descriptors, deferredQuery) : [],
    [vocab.data, deferredQuery],
  );
  const focus = id ? descriptors.get(meshNumber(id)) : undefined;
  const bucket = focus ? meshBucket(focus[0]) : -1;
  const queryBucket = useQuery({
    queryKey: ["mesh-neighbors", neighborhoodManifest.revision, bucket],
    queryFn: ({ signal }) => loadNeighborhoodBucket(bucket, signal),
    enabled: bucket >= 0,
    staleTime: Infinity,
    gcTime: 120000,
  });
  const neighborhood = focus ? queryBucket.data?.[String(meshNumber(focus[0]))] : undefined;
  const corrupt = Boolean(focus && queryBucket.data && !neighborhood);
  const graph = useMemo(
    () => focus && neighborhood?.[2].length ? neighborhoodGraph(focus, neighborhood, descriptors) : undefined,
    [focus, neighborhood, descriptors],
  );
  const lastPage = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);

  return (
    <main className="h-full overflow-auto px-3 py-5 sm:px-5">
      <div className="mx-auto max-w-[1500px] space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold">{t("Vizinhanças MeSH", "MeSH neighborhoods")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {number(neighborhoodManifest.descriptorCount)} {t("descritores MeSH", "MeSH descriptors")} {neighborhoodManifest.edition}
              {" · "}{t("Edição anual completa do PubMed", "Complete annual PubMed baseline")}
            </p>
          </div>
          <nav className="flex gap-4 text-sm text-primary">
            <a className="underline underline-offset-4" href="/?dataset=archive">{t("Visão geral do atlas", "Atlas overview")}</a>
            <a className="underline underline-offset-4" href="/?dataset=pubmed">{t("PubMed ao vivo", "Live PubMed")}</a>
          </nav>
        </header>

        <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <section className={panel}>
            <form onSubmit={(event) => {
              event.preventDefault();
              const first = matches[currentPage * PAGE_SIZE];
              if (deferredQuery === query && first) onSelect(first.descriptor[0]);
            }}>
              <label className="block text-sm font-medium" htmlFor="mesh-catalog-search">
                {t("Buscar por nome, sinônimo ou ID", "Search by name, synonym, or ID")}
              </label>
              <div className="mt-2 flex items-center gap-2 rounded-md border border-border px-2">
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  type="search"
                  className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  id="mesh-catalog-search"
                  placeholder="Heart Attack"
                  value={query}
                  maxLength={160}
                  onChange={(e) => { setQuery(e.target.value); setPage(0); }}
                />
              </div>
            </form>

            {vocab.isPending && <p className="mt-3 text-sm text-muted-foreground" role="status">{t("Carregando vocabulário…", "Loading vocabulary…")}</p>}
            {vocab.isError && <div role="alert" className="mt-3 space-y-2">
              <p className="text-sm">{t("Não foi possível carregar o vocabulário MeSH.", "The MeSH vocabulary could not be loaded.")}</p>
              <Button size="sm" variant="outline" onClick={() => void vocab.refetch()}>{t("Tentar novamente", "Retry")}</Button>
            </div>}
            {vocab.data && deferredQuery.trim() && <>
              <p className="mt-3 text-xs text-muted-foreground" role="status">
                {matches.length ? `${number(matches.length)} ${t("descritores encontrados", "descriptors found")}`
                  : t("Nenhum descritor encontrado.", "No descriptors found.")}
              </p>
              <ul className="mt-1 divide-y divide-border">
                {matches.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(({ descriptor, matchedTerm }) => (
                  <li key={descriptor[0]}>
                    <button type="button" aria-pressed={focus?.[0] === descriptor[0]}
                      className="w-full rounded px-2 py-2 text-left text-sm hover:bg-secondary aria-pressed:bg-secondary"
                      onClick={() => onSelect(descriptor[0])}>
                      <span className="block font-medium">{descriptor[1]}</span>
                      <span className="block text-xs text-muted-foreground">
                        {descriptor[0]}{matchedTerm && ` · ${t("Sinônimo", "Synonym")}: ${matchedTerm}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {!!lastPage && <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                <Button size="sm" variant="outline" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>{t("Anterior", "Previous")}</Button>
                <span>{currentPage + 1} / {lastPage + 1}</span>
                <Button size="sm" variant="outline" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>{t("Próxima", "Next")}</Button>
              </div>}
            </>}
          </section>

          <section className={panel}>
            {!focus && <p className="text-sm text-muted-foreground">
              {id && vocab.data
                ? t("Esse ID não consta no vocabulário MeSH 2026.", "This ID is absent from the 2026 MeSH vocabulary.")
                : t("Selecione um descritor para ver os conceitos indexados nos mesmos artigos.", "Select a descriptor to see concepts indexed in the same articles.")}
            </p>}
            {focus && <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold">{focus[1]}</h2>
                  <p className="text-sm text-muted-foreground">{focus[0]}</p>
                </div>
                <a className="inline-flex items-center gap-1 text-sm text-primary underline underline-offset-4"
                  href={meshPubmedLink(focus)} target="_blank" rel="noreferrer">
                  {t("Consultar no PubMed", "Search PubMed")} <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </div>
              {queryBucket.isPending && <p className="mt-3 text-sm text-muted-foreground" role="status">{t("Carregando conexões…", "Loading connections…")}</p>}
              {(queryBucket.isError || corrupt) && <div role="alert" className="mt-3 space-y-2">
                <p className="text-sm">{t("Não foi possível carregar as conexões desta revisão.", "Connections for this revision could not be loaded.")}</p>
                <Button size="sm" variant="outline" onClick={() => void queryBucket.refetch()}>{t("Tentar novamente", "Retry")}</Button>
              </div>}
              {neighborhood && <>
                <p className="mt-2 text-sm text-muted-foreground">
                  {number(neighborhood[0])} {t("PMIDs com data associados ao descritor", "dated PMIDs associated with the descriptor")}
                  {" · "}{number(neighborhood[1])} {t("vizinhos no vocabulário MeSH 2026", "neighbors in the 2026 MeSH vocabulary")}.
                </p>
                {!graph && <p className="mt-4 text-sm" role="status">
                  {neighborhood[0] === 0
                    ? t("O descritor está no vocabulário, mas sem PMIDs com data associados nesta edição.", "This vocabulary descriptor has no associated dated PMIDs in this baseline.")
                    : t("Este descritor não coocorre com outros descritores MeSH 2026 nesta edição.", "This descriptor has no co-occurrences with other 2026 MeSH descriptors in this baseline.")}
                </p>}
                {graph && <>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {t(`Mostrando ${graph.edges.length} de ${number(neighborhood[1])} vizinhos, por número de PMIDs em comum.`,
                      `Showing ${graph.edges.length} of ${number(neighborhood[1])} neighbors by shared PMID count.`)}
                  </p>
                  <div className="mt-4 grid gap-3 xl:grid-cols-[minmax(0,1fr)_305px]">
                    <div className="h-72 overflow-hidden rounded-lg border border-border bg-background sm:h-[430px]">
                      <ScienceMap key={focus[0]} graph={graph} layout="force" colorMode="category" showEdges
                        selected={0} theme={theme} accent={accent}
                        nodeCountLabel={(index) => index === 0 ? "PMIDs" : t("PMIDs em comum", "shared PMIDs")} onSelect={(index) => {
                          if (index !== null && index > 0) onSelect(graph.nodes[index]!.id);
                        }} />
                    </div>
                    <div className="max-h-[430px] overflow-y-auto rounded-lg border border-border">
                      <ol className="divide-y divide-border" aria-label={t("Vizinhos por coocorrência", "Neighbors by co-occurrence")}>
                        {graph.nodes.slice(1).map((node) => (
                          <li className="flex items-center" key={node.id}>
                            <button type="button" className="min-w-0 flex-1 px-3 py-2 text-left text-sm hover:bg-secondary"
                              onClick={() => onSelect(node.id)}>
                              <span className="block">{node.label}</span>
                              <span className="text-xs tabular-nums text-muted-foreground">{number(node.pubs)} {t("PMIDs em comum", "shared PMIDs")}</span>
                            </button>
                            <a className="shrink-0 p-3 text-primary" href={meshPubmedLink(focus, descriptors.get(meshNumber(node.id))!)}
                              aria-label={t(`Consultar a coocorrência com ${node.label} no PubMed`, `Search co-occurrence with ${node.label} on PubMed`)}
                              target="_blank" rel="noreferrer"><ExternalLink className="size-4" /></a>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                </>}
              </>}
            </>}
          </section>
        </div>
      </div>
    </main>
  );
}
