import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";
import { ScienceMap } from "./ScienceMap";
import { ScienceMap3D } from "./ScienceMap3D";
import type { ScienceGraph } from "../lib/science-data";
import type { MapCommand } from "../lib/map-navigation";
import { searchMesh } from "../lib/mesh-search";
import { meshVocabulary } from "../lib/bundled-articles";
import { measureMap, suggestMap } from "../lib/pubmed-map.functions";
import seed from "../lib/pubmed-map.json";
import coverage from "../lib/pubmed-coverage.json";
import { Button } from "./ui/button";

type Entry = (typeof seed.entries)[number];
type Scope = { field: "mesh" | "text"; from: number | null; to: number | null };
const initial: Scope = { field: "mesh", from: null, to: null };
const url = (r: Entry) => "https://pubmed.ncbi.nlm.nih.gov/?term=" + encodeURIComponent(r.term);
export function PubmedMap({ from, to, mesh }: {
  from?: number | undefined; to?: number | undefined; mesh?: string | undefined;
} = {}) {
  const en = useLanguage().language === "en",
    t = (a: string, b: string) => (en ? b : a);
  const fmt = (n: number) => n.toLocaleString(en ? "en-US" : "pt-BR");
  const { theme, accent } = useTheme();
  const { data: vocab, isError } = useQuery({
    queryKey: ["mesh-vocabulary"],
    queryFn: meshVocabulary,
    staleTime: Infinity,
  });
  const periodPreset = from !== undefined || to !== undefined;
  const openingScope = periodPreset ? { ...initial, from: from ?? null, to: to ?? null } : initial;
  const [terms, setTerms] = useState<string[]>(periodPreset ? [] : seed.terms);
  const [rows, setRows] = useState<Entry[]>(periodPreset ? [] : seed.entries);
  const [scope, setScope] = useState(openingScope);
  const [draft, setDraft] = useState(openingScope);
  const [selected, select] = useState(0);
  const [typed, type] = useState(mesh ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [related, setRelated] = useState<{ received: number; labels: string[] } | null>(null);
  const [three, setThree] = useState(false);
  const [command, send] = useState<MapCommand>({ action: "fit", sequence: 0 });
  const stop = useRef(false);
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );
  const dict = useMemo(() => new Map(vocab?.descriptors.map((d) => [d[1], d])), [vocab]);
  const hits = useMemo(
    () => draft.field === "mesh" && vocab ? searchMesh(vocab.descriptors, typed) : [],
    [typed, vocab, draft.field],
  );
  const suggestions = hits.slice(0, 18);
  const exact = hits.filter((item) => item.score <= 1);
  const label = draft.field === "text" ? typed.trim()
    : exact.find((item) => item.score === 0 && item.descriptor[1] === typed.trim())?.descriptor[1]
      ?? (exact.length === 1 ? exact[0]!.descriptor[1] : undefined);
  const changed = JSON.stringify(scope) !== JSON.stringify(draft);
  const invalid =
    [draft.from, draft.to].some(
      (n) => n !== null && (!Number.isInteger(n) || n < 1000 || n > 3000),
    ) || (draft.from ?? 1000) > (draft.to ?? 3000);
  const single = (i: number) => rows.find((r) => r.i === i && r.j === i);
  const graph = useMemo<ScienceGraph>(() => {
    const edges: ScienceGraph["edges"] = rows
      .filter((r) => r.i !== r.j && r.total > 0)
      .map((r) => [r.i, r.j, r.total]);
    const nodes = terms.map((term, i) => {
      const d = scope.field === "mesh" ? dict.get(term) : undefined;
      const theta = (i * Math.PI * 2) / terms.length - Math.PI / 2;
      const x = terms.length > 1 ? Math.cos(theta) * 75 : 0,
        y = terms.length > 1 ? Math.sin(theta) * 75 : 0,
        tree = d?.[2][0] ?? "";
      return {
        id: d?.[0] ?? term,
        label: term,
        x,
        y,
        hx: x,
        hy: y,
        z: Math.sin(2 * theta) * 32,
        tree,
        cat: tree[0] ?? "X",
        pubs: single(i)?.total ?? 0,
        deg: edges.filter(([a, b]) => a === i || b === i).length,
        growth: 0,
        growthAvailable: false,
      };
    });
    return {
      nodes,
      edges,
      meta: {
        source: "PubMed",
        n_articles: coverage.all.total,
        n_edges: edges.length,
        n_nodes: nodes.length,
        cutoff_year: scope.to ?? new Date().getFullYear(),
        corpus_max_year: new Date().getFullYear(),
      },
      features: [],
      model: { type: "none", mean: [], std: [], coef: [], intercept: 0 },
      categories: [...new Set(nodes.map((n) => n.cat))].map((id) => ({ id, label: id })),
    };
  }, [rows, terms, dict, scope]);
  const target = terms[selected]!;
  const incident = rows
    .filter((r) => r.i !== r.j && (r.i === selected || r.j === selected))
    .sort((a, b) => b.total - a.total);
  function pick(i: number | null) {
    select(i ?? 0);
    setRelated(null);
  }
  async function populate(next: string[], keep: Entry[], period: Scope, focus: number) {
    stop.current = false;
    setBusy(true);
    setError(false);
    setRelated(null);
    setTerms(next);
    setScope(period);
    setRows(keep);
    select(focus);
    type("");
    try {
      for (let gap = 0; gap < next.length; gap++)
        for (let i = 0; i + gap < next.length; i++) {
          const j = i + gap;
          if (stop.current) return;
          if (keep.some((r) => r.i === i && r.j === j)) continue;
          const result = await measureMap({
            data: { ...period, terms: i === j ? [next[i]!] : [next[i]!, next[j]!] },
          });
          setRows((prev) => [...prev, { i, j, ...result }]);
        }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  async function discover() {
    setBusy(true);
    setError(false);
    setRelated(null);
    try {
      setRelated(await suggestMap({ data: { ...scope, terms: [target] } }));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  function add(l: string) {
    if (terms.length < 12 && !terms.includes(l))
      void populate([...terms, l], rows, scope, terms.length);
  }
  function remove(i: number) {
    const next = terms.filter((_, j) => i !== j);
    setTerms(next);
    setRows(
      rows
        .filter((r) => r.i !== i && r.j !== i)
        .map((r) => ({ ...r, i: r.i - Number(r.i > i), j: r.j - Number(r.j > i) })),
    );
    pick(0);
  }
  const card = "rounded-xl border border-border bg-card p-4 space-y-3";
  const control = "rounded-md border border-border bg-background px-2 py-1.5 text-sm min-w-0";
  const max = (terms.length * (terms.length + 1)) / 2;
  const bad = !label || /["\[\]]/.test(label);
  return (
    <main className="h-full overflow-auto p-3 md:p-5">
      <div className="mx-auto max-w-[1500px] space-y-3">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-semibold">
              {t("Mapa do PubMed", "PubMed map")}
            </h1>
            <p className="text-sm text-muted-foreground">
              {fmt(coverage.all.total)} {t("registros no índice em", "index records on")}{" "}
              {coverage.all.at.slice(0, 10)} · {t("subgrafo sob demanda", "on-demand subgraph")}
            </p>
          </div>
          <nav className="flex gap-4 text-sm text-primary">
            <a className="underline" href="/?dataset=archive">{t("Mapas históricos", "Historical maps")}</a>
            <a className="underline" href="/?dataset=mesh">{t("Vizinhanças MeSH", "MeSH neighborhoods")}</a>
          </nav>
        </header>
        {periodPreset && (
          <p className="text-sm text-muted-foreground">
            {t("Período pré-selecionado. As contagens consultam o índice atual do PubMed. Escolha os descritores para montar a rede.",
              "Dates are preselected. Counts query the current PubMed index. Choose descriptors to build the graph.")}
          </p>
        )}
        <div className="grid gap-3 xl:grid-cols-[280px_minmax(0,1fr)_305px]">
          <section className={card}>
            <h2 className="font-semibold">{t("Explorar conceitos", "Explore concepts")}</h2>
            <fieldset disabled={busy} className="space-y-3">
              <select
                className={control + " w-full"}
                aria-label={t("Índice", "Index")}
                value={draft.field}
                onChange={(e) => setDraft({ ...draft, field: e.target.value as Scope["field"] })}
              >
                <option value="mesh">MeSH · {fmt(dict.size)}</option>
                <option value="text">{t("Título e resumo", "Title and abstract")}</option>
              </select>
              <div className="flex gap-2">
                {(["from", "to"] as const).map((key, i) => (
                  <label key={key} className="min-w-0 text-xs">
                    {i ? t("Até", "To") : t("Desde", "From")}
                    <input
                      type="number"
                      min={1000}
                      max={3000}
                      className={control + " w-full"}
                      placeholder={t("Livre", "Any")}
                      value={draft[key] ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          [key]: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              {changed && (
                <Button
                  variant="outline"
                  disabled={invalid || draft.field !== scope.field}
                  onClick={() => void populate(terms, [], draft, selected)}
                >
                  {t("Aplicar período", "Apply dates")}
                </Button>
              )}
              <input
                className={control + " w-full"}
                placeholder={
                  draft.field === "mesh"
                    ? t("Nome MeSH, sinônimo ou ID", "MeSH name, synonym, or ID")
                    : t("Palavra ou expressão", "Word or phrase")
                }
                maxLength={200}
                value={typed}
                onChange={(e) => type(e.target.value)}
                list="map-descriptors"
              />
              <datalist id="map-descriptors">
                {suggestions.map(({ descriptor: [id, label], matchedTerm }) => (
                  <option key={id} value={label}>{matchedTerm ?? id}</option>
                ))}
              </datalist>
              {isError && (
                <p>
                  {t("Vocabulário indisponível. Use texto.", "Vocabulary unavailable. Use text.")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={bad || invalid}
                  onClick={() => void populate([label!], [], draft, 0)}
                >
                  {t("Novo mapa", "New map")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={changed || bad || terms.includes(label!) || terms.length >= 12}
                  onClick={() => add(label!)}
                >
                  + {t("Adicionar", "Add")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Até 12 termos por vista. Cada par consulta todo o índice no período. Ao trocar o campo, inicie um novo mapa.",
                  "Up to 12 terms per view. Every pair queries the entire index for the period. Start a new map when changing field.",
                )}
              </p>
            </fieldset>
            {terms.map((term, i) => (
              <div key={term} className="flex gap-2 text-sm">
                <button
                  onClick={() => pick(i)}
                  className={
                    "min-w-0 flex-1 text-left break-words " +
                    (i === selected ? "font-semibold text-primary" : "")
                  }
                >
                  {term}
                </button>
                <span>{single(i) ? fmt(single(i)!.total) : "…"}</span>
                <button
                  disabled={busy || terms.length === 1}
                  aria-label={t("Remover ", "Remove ") + term}
                  onClick={() => remove(i)}
                >
                  ×
                </button>
              </div>
            ))}
          </section>
          <section className={card + " min-w-0"}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <b>
                {graph.edges.length} {t("ligações", "links")}
              </b>{" "}
              · {scope.field === "mesh" ? "MeSH" : t("Texto", "Text")} ·{" "}
              {!scope.from && !scope.to
                ? t("Todos os anos", "All years")
                : (scope.from ?? "…") + " – " + (scope.to ?? "…")}
              <Button
                className="ml-auto"
                size="sm"
                variant="outline"
                onClick={() => setThree(!three)}
              >
                {three ? "2D" : "3D"}
              </Button>
              {(["zoom-out", "fit", "zoom-in", "export"] as const).map((action, k) => (
                <Button
                  size="sm"
                  variant="outline"
                  key={action}
                  aria-label={action}
                  onClick={() => send({ action, sequence: command.sequence + 1 })}
                >
                  {["−", "⌖", "+", "PNG"][k]}
                </Button>
              ))}
            </div>
            <div className="relative h-[50vh] min-h-[300px] overflow-hidden rounded-lg bg-background">
              {three ? (
                <ScienceMap3D
                  graph={graph}
                  theme={theme}
                  accent={accent}
                  command={command}
                  selected={selected}
                  onSelect={pick}
                  showEdges
                  autoRotate={false}
                />
              ) : (
                <ScienceMap
                  graph={graph}
                  theme={theme}
                  accent={accent}
                  command={command}
                  selected={selected}
                  onSelect={pick}
                  layout="force"
                  colorMode="category"
                  showEdges
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {rows.length}/{max} {t("contagens", "counts")}
              {busy ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    stop.current = true;
                  }}
                >
                  {t("Parar após consulta", "Stop after query")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void populate(terms, rows.length === max ? [] : rows, scope, selected)
                  }
                >
                  {rows.length === max ? t("Atualizar", "Refresh") : t("Continuar", "Resume")}
                </Button>
              )}
              <a
                className="text-primary underline"
                download="pubmed-map.json"
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(JSON.stringify({ scope, terms, rows }, null, 2))
                }
              >
                {t("Exportar dados", "Export data")}
              </a>
            </div>
            {error && (
              <p role="alert">
                {t(
                  "Falha do NCBI. Consultas pendentes não são zeros.",
                  "NCBI request failed. Pending counts are not zeros.",
                )}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {t(
                "A espessura das ligações selecionadas usa escala logarítmica. A posição é ilustrativa. Selecione um nó para consultar os pesos e as fontes. Cada ligação indica coocorrência, sem inferência causal.",
                "Selected link widths use a logarithmic scale. Positions are illustrative. Select a node for weights and sources. Links show co-occurrence without causal inference.",
              )}
            </p>
          </section>
          <section className={card}>
            <h2 className="font-semibold break-words">{target ?? t("Selecione um conceito", "Choose a concept")}</h2>
            {single(selected) && (
              <a
                className="block text-sm text-primary underline"
                target="_blank"
                rel="noreferrer"
                href={url(single(selected)!)}
              >
                {fmt(single(selected)!.total)} {t("registros", "records")} ↗ ·{" "}
                {single(selected)!.at.slice(0, 10)}
              </a>
            )}
            <Button
              size="sm"
              disabled={busy || !target || terms.length >= 12 || scope.field !== "mesh"}
              onClick={() => void discover()}
            >
              {t("Sugerir vizinhos MeSH", "Suggest MeSH neighbors")}
            </Button>
            {related && (
              <div className="text-xs space-y-1">
                <p>
                  {t("Sugestões em", "Suggestions from")} {related.received}{" "}
                  {t(
                    "artigos por relevância. Clique para contar no índice completo.",
                    "relevance-ranked papers. Click for full-index counts.",
                  )}
                </p>
                {related.labels
                  .filter((l) => !terms.includes(l) && dict.has(l))
                  .slice(0, 8)
                  .map((l) => (
                    <button
                      className="block text-left text-primary"
                      disabled={busy}
                      key={l}
                      onClick={() => add(l)}
                    >
                      + {l}
                    </button>
                  ))}
              </div>
            )}
            {incident.map((r) => {
              const j = r.i === selected ? r.j : r.i;
              return (
                <div key={j} className="border-t pt-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <button className="text-left break-words" onClick={() => pick(j)}>
                      {terms[j]}
                    </button>
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={url(r)}
                      className="text-primary underline"
                    >
                      {fmt(r.total)} ↗
                    </a>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {r.at.slice(0, 10)} ·{" "}
                    <a
                      className="underline"
                      href={
                        "/hypotheses?" +
                        new URLSearchParams({
                          source: "pubmed",
                          a: target,
                          c: terms[j]!,
                          cutoff: String(scope.to ?? new Date().getFullYear()),
                        })
                      }
                    >
                      {t("Investigar até o corte", "Investigate through cutoff")}
                    </a>
                  </div>
                </div>
              );
            })}
          </section>
        </div>
      </div>
    </main>
  );
}
