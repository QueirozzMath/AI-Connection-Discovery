import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLanguage } from "./LanguageProvider";
import { foldMeshTerm } from "../lib/mesh-search";
import { Button } from "./ui/button";

const PAGE_SIZE = 30;

export function DecadeConnections({
  id,
  start,
  end,
  rows,
  loading,
  error,
  retry,
  focus,
}: {
  id: string;
  start: number;
  end: number;
  rows: { id: string; label: string; count: number }[] | undefined;
  loading: boolean;
  error: boolean;
  retry: () => void;
  focus: (id: string) => void;
}) {
  const [text, setText] = useState("");
  const [page, setPage] = useState(0);
  const en = useLanguage().language === "en";
  const tr = (pt: string, english: string) => (en ? english : pt);
  const fmt = (n: number) => n.toLocaleString(en ? "en-US" : "pt-BR");
  const query = foldMeshTerm(text);
  const filtered = rows?.filter(
    (row) =>
      !query || foldMeshTerm(row.label).includes(query) || row.id.toLowerCase().includes(query),
  );
  return (
    <section
      className="space-y-2 rounded-lg border p-3 text-sm"
      aria-label={tr("Vizinhança completa do período", "Full period neighborhood")}
    >
      <h3 className="font-medium">{tr("Vizinhança completa", "Full neighborhood")}</h3>
      <Link
        to="/hypotheses"
        search={{ source: "decade", from: start === 1800 && end === 2027 ? 0 : start, cutoff: end, a: id }}
        className="block text-primary underline"
      >
        {tr("Investigar este descritor com agentes", "Investigate this descriptor with agents")}
      </Link>
      {loading && (
        <p role="status">{tr("Mostrando conexões disponíveis; carregando a vizinhança completa…", "Showing available connections; loading the complete neighborhood…")}</p>
      )}
      {error && (
        <Button size="sm" variant="outline" onClick={retry}>
          {tr("Repetir consulta de conexões", "Retry connections query")}
        </Button>
      )}
      {rows && (
        <p className="text-xs text-muted-foreground">
          {fmt(rows.length)}{" "}
          {tr(
            "descritores com coocorrência. Até 160 ligações são desenhadas; a lista e a inferência continuam completas.",
            "co-indexed descriptors. Up to 160 edges are drawn; the list and inference remain complete.",
          )}
        </p>
      )}
      {!!rows?.length && (
        <>
          <input
            value={text}
            placeholder={tr("Filtrar por descritor ou ID", "Filter by descriptor or ID")}
            aria-label={tr("Filtrar conexões", "Filter connections")}
            onChange={(e) => {
              setText(e.target.value);
              setPage(0);
            }}
            className="w-full rounded border bg-background px-2 py-1"
          />
          <ul className="max-h-56 space-y-1 overflow-y-auto">
            {filtered?.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => focus(row.id)}
                  className="flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left hover:bg-muted"
                >
                  <span>{row.label}</span>
                  <span className="tabular-nums text-muted-foreground">{fmt(row.count)}</span>
                </button>
              </li>
            ))}
          </ul>
          {!filtered?.length && (
            <p className="text-xs">{tr("Nenhuma correspondência.", "No matches.")}</p>
          )}
          {!!filtered?.length && filtered.length > PAGE_SIZE && (
            <nav className="flex items-center justify-between gap-1">
              <Button
                size="sm"
                variant="outline"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                {tr("Anterior", "Previous")}
              </Button>
              <span>
                {page + 1} / {Math.ceil(filtered.length / PAGE_SIZE)}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={(page + 1) * PAGE_SIZE >= filtered.length}
                onClick={() => setPage(page + 1)}
              >
                {tr("Próxima", "Next")}
              </Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
