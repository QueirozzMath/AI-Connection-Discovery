import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLanguage } from "@/components/LanguageProvider";
import { mapIndexedSearch, mapSearchIndex } from "@/lib/map-api.functions";

type SearchMode = "lexical" | "semantic" | "hybrid";

export function IndexedArticleSearch() {
  const en = useLanguage().language === "en";
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<SearchMode>("lexical");
  const status = useQuery({
    queryKey: ["knowledge-search-index"],
    queryFn: () => mapSearchIndex(),
    staleTime: 30_000,
  });
  const search = useMutation({ mutationFn: mapIndexedSearch });
  const ready = status.data?.status === "ready" && status.data.cutoff !== undefined;
  return (
    <section className="space-y-4 rounded-xl border border-border bg-surface p-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">
          {en ? "Indexed corpus search" : "Busca no corpus indexado"}
        </h2>
        {ready ? (
          <p className="text-sm text-muted-foreground">
            {status.data?.documents?.toLocaleString(en ? "en-US" : "pt-BR")}{" "}
            {en ? "eligible abstracts · through" : "resumos elegíveis · até"} {status.data?.cutoff}{" "}
            ·{" "}
            {en
              ? "local/connected corpus, not full PubMed"
              : "corpus conectado, não PubMed completo"}
          </p>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {status.isPending
              ? en
                ? "Checking index…"
                : "Consultando índice…"
              : en
                ? "A sealed Knowledge Engine search index is required. No live PubMed fallback."
                : "É necessário conectar um índice concluído do Knowledge Engine. Não há substituição por consultas ao PubMed."}
          </p>
        )}
        {!ready && !status.isPending && (
          <button
            type="button"
            className="text-sm text-primary underline"
            onClick={() => void status.refetch()}
          >
            {en ? "Retry connection" : "Verificar conexão novamente"}
          </button>
        )}
      </div>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && query.trim() && status.data?.cutoff !== undefined)
            search.mutate({
              data: { query: query.trim(), cutoff: status.data.cutoff, mode, limit: 20 },
            });
        }}
      >
        <label className="block text-sm font-medium">
          {en
            ? "Scientific query (English recommended)"
            : "Consulta científica (preferencialmente em inglês)"}
          <input
            className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2"
            value={query}
            maxLength={500}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. mitochondrial oxidative stress in neurodegeneration"
          />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            {en ? "Retrieval mode" : "Modo de recuperação"}
            <select
              className="mt-1 block rounded-md border border-border bg-background p-2"
              value={mode}
              onChange={(e) => setMode(e.target.value as SearchMode)}
            >
              <option value="hybrid">{en ? "Hybrid · BM25 + LSA" : "Híbrida · BM25 + LSA"}</option>
              <option value="lexical">{en ? "Textual · BM25" : "Textual · BM25"}</option>
              <option value="semantic">{en ? "Semantic · LSA" : "Semântica · LSA"}</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={!ready || !query.trim() || search.isPending}
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
          >
            {search.isPending ? (en ? "Searching…" : "Buscando…") : en ? "Search" : "Buscar"}
          </button>
        </div>
      </form>
      {search.isError && (
        <p role="alert" className="text-sm text-destructive">
          {en
            ? "Index query failed. Retry; this does not mean evidence is absent."
            : "Falha na consulta ao índice. Tente novamente; isso não indica ausência de evidências."}
        </p>
      )}
      {search.data && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm text-muted-foreground">
            {search.data.papers.length} {en ? "candidates for" : "candidatos para"} “
            {search.data.query}” · {search.data.mode} · {search.data.indexCutoff}.{" "}
            {en
              ? "Relevance ranking is not scientific validation."
              : "A relevância não equivale a validação científica."}
          </p>
          {search.data.papers.map((paper) => (
            <article key={paper.pmid} className="rounded-lg border border-border p-3">
              <a
                href={`https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(paper.pmid)}/`}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary hover:underline"
              >
                {paper.title || `PMID ${paper.pmid}`}
              </a>
              <p className="mt-1 text-xs text-muted-foreground">
                {paper.year} · PMID {paper.pmid}
              </p>
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer">{en ? "Abstract" : "Resumo"}</summary>
                <p className="mt-2 whitespace-pre-wrap leading-relaxed">{paper.abstract}</p>
              </details>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
