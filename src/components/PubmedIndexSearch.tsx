import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLanguage } from "@/components/LanguageProvider";
import { Button } from "@/components/ui/button";
import { findPubmedArticles } from "@/lib/pubmed-search.functions";
import {
  PUBMED_PAGE_SIZE,
  PUBMED_SEARCH_WINDOW,
  pubmedTerm,
  type PubmedSearchInput,
} from "@/lib/pubmed-search";

export function PubmedIndexSearch() {
  const en = useLanguage().language === "en";
  const [input, setInput] = useState<PubmedSearchInput | null>(null);
  const [term, setTerm] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const invalidRange = Boolean(from && to && Number(from) > Number(to));
  const result = useQuery({
    queryKey: ["pubmed-live-search", input],
    queryFn: () => findPubmedArticles({ data: input! }),
    enabled: input !== null,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const page = result.data;
  const locale = en ? "en" : "pt-BR";

  function search(event: FormEvent) {
    event.preventDefault();
    if (invalidRange || !term.trim()) return;
    const data = {
      term: term.trim(),
      offset: 0,
      ...(from && { from: Number(from) }),
      ...(to && { to: Number(to) }),
    };
    if (
      input &&
      input.offset === 0 &&
      input.term === data.term &&
      input.from === data.from &&
      input.to === data.to
    )
      void result.refetch();
    else setInput(data);
  }
  const field = "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
  return (
    <section className="rounded-xl border border-border bg-surface p-4 sm:p-6">
      <h2 className="font-semibold">
        {en ? "Search the full PubMed index" : "Pesquisar no índice completo do PubMed"}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {en
          ? "Live citation search from the U.S. National Library of Medicine (NLM). The graph uses its own historical sample."
          : "Consulta de referências diretamente à National Library of Medicine (NLM). O grafo usa sua própria amostra histórica."}
      </p>
      <form
        className="my-4 grid items-end gap-3 sm:grid-cols-[minmax(10rem,1fr)_6rem_6rem_auto]"
        onSubmit={search}
      >
        <label className="text-sm">
          {en ? "Terms, PMID or PubMed query" : "Termos, PMID ou consulta em sintaxe PubMed"}
          <input
            className={field}
            type="search"
            required
            maxLength={300}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        <label className="text-sm">
          {en ? "From year" : "Do ano"}
          <input
            className={field}
            type="number"
            min="1000"
            max="3000"
            step="1"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="text-sm">
          {en ? "To year" : "Até o ano"}
          <input
            className={field}
            type="number"
            min="1000"
            max="3000"
            step="1"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <Button disabled={!term.trim() || invalidRange} type="submit">
          {en ? "Search" : "Pesquisar"}
        </Button>
      </form>
      {invalidRange && (
        <p className="mb-3 text-sm" role="alert">
          {en
            ? "The end year must be at least the start year."
            : "O ano final deve ser igual ou posterior ao inicial."}
        </p>
      )}
      {input && (
        <a
          className="text-sm text-primary underline"
          href={`https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(pubmedTerm(input))}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {en ? "Open this search in PubMed" : "Abrir esta busca no PubMed"}
        </a>
      )}
      {input && result.isFetching && (
        <p className="mt-3 text-sm" role="status">
          {en ? "Searching PubMed…" : "Consultando o PubMed…"}
        </p>
      )}
      {input && result.isError && (
        <div className="mt-3 text-sm" role="alert">
          {en
            ? "The query could not be completed. Check its syntax or retry."
            : "A consulta não foi concluída. Confira a sintaxe ou tente novamente."}
          <Button type="button" variant="link" onClick={() => void result.refetch()}>
            {en ? "Retry" : "Tentar novamente"}
          </Button>
        </div>
      )}
      {page && input && !result.isError && (
        <div className="mt-4 space-y-3">
          <p role="status" className="text-sm">
            {page.total.toLocaleString(locale)}{" "}
            {en ? "matching citations" : "referências encontradas"} ·{" "}
            {new Date(page.retrievedAt).toLocaleDateString(locale)}
          </p>
          {page.total > PUBMED_SEARCH_WINDOW && (
            <p className="text-sm text-muted-foreground">
              {en
                ? "PubMed makes the first 10,000 matches available per query. Narrow the terms or dates for deeper coverage."
                : "O PubMed disponibiliza os primeiros 10.000 resultados por consulta. Refine os termos ou o período para explorar mais registros."}
            </p>
          )}
          {page.records.length > 0 && (
            <ol start={page.offset + 1} className="divide-y divide-border">
              {page.records.map((item) => (
                <li key={item.pmid} className="py-3">
                  <a
                    className="font-medium text-primary hover:underline"
                    href={`https://pubmed.ncbi.nlm.nih.gov/${item.pmid}/`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.title}
                  </a>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[item.journal, item.date, `PMID ${item.pmid}`].filter(Boolean).join(" · ")}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {page.total > 0 && page.records.length === 0 && (
            <p className="text-sm">
              {en
                ? "No citation details are available on this page."
                : "Os detalhes dos registros desta página estão indisponíveis."}
            </p>
          )}
          {(page.offset > 0 || page.next !== null) && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                disabled={page.offset === 0 || result.isFetching}
                onClick={() =>
                  setInput({ ...input, offset: Math.max(0, page.offset - PUBMED_PAGE_SIZE) })
                }
              >
                {en ? "Previous" : "Anterior"}
              </Button>
              <span className="text-sm">
                {en ? "Page" : "Página"} {page.offset / PUBMED_PAGE_SIZE + 1}
              </span>
              <Button
                variant="outline"
                disabled={page.next === null || result.isFetching}
                onClick={() => {
                  if (page.next !== null) setInput({ ...input, offset: page.next });
                }}
              >
                {en ? "Next" : "Próxima"}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
