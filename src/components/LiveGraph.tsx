import { PubmedIndexSearch } from "./PubmedIndexSearch";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLanguage } from "./LanguageProvider";
import { useAgentSession } from "./AgentSessionProvider";
import { Button } from "./ui/button";
import { InvestigationPanel } from "./InvestigationPanel";
import { AiSettingsPanel } from "./AiSettingsPanel";
import { getAiConfiguration } from "../lib/hypothesis.functions";
import { meshVocabulary } from "../lib/bundled-articles";
import { analyzeLiveGraph } from "../lib/live-graph.functions";
import coverage from "../lib/pubmed-coverage.json";

export function LiveGraph({initial}:{initial:{a:string;c:string;cutoff:number}}) {
  const { language } = useLanguage(),
    en = language === "en";
  const tr = (pt: string, eng: string) => (en ? eng : pt);
  const number = (x: number) => x.toLocaleString(en ? "en-US" : "pt-BR");
  const { ai, apiKey } = useAgentSession();
  const cfg = useQuery({
    queryKey: ["ai-configuration"],
    queryFn: () => getAiConfiguration(),
    staleTime: 60000,
  });
  const vocab = useQuery({
    queryKey: ["live-vocabulary"],
    queryFn: meshVocabulary,
    staleTime: Infinity,
  });
  const [fields, setFields] = useState(initial.a&&initial.c?[initial.a,"",initial.c]:["Diabetes Mellitus, Type 2", "Obesity", "Hypertension"]);
  const [year, setYear] = useState(initial.cutoff>=1800&&initial.cutoff<=new Date().getFullYear()?initial.cutoff:new Date().getFullYear());
  const [selected, setSelected] = useState(0);
  const search = useMutation({ mutationFn: analyzeLiveGraph, retry: false });
  const r = search.data,
    p = r?.plans[selected];
  const resolve = (s: string) =>
    vocab.data?.descriptors.find(
      ([id, label]) =>
        id === s.trim().toUpperCase() || label.toLowerCase() === s.trim().toLowerCase(),
    )?.[1];
  const [a, b, c] = fields.map(resolve);
  const ready =
    ai.mode === "free" ||
    Boolean(
      ai.model.trim() &&
      (ai.mode === "custom"
        ? cfg.data?.customEndpoints.includes(ai.baseUrl.replace(/\/+$/, ""))
        : apiKey),
    );
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-5 p-5">
        <header>
          <h2 className="text-xl font-semibold">
            PubMed · {number(coverage.all.total)} {tr("registros", "records")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {tr("Índice remoto do NCBI. Contagem global em", "Remote NCBI index. Global count on")}{" "}
            {coverage.all.at.slice(0, 10)}.{" "}
            {tr(
              "Consultas ao vivo por descritor MeSH exato. O mapa histórico continua amostral.",
              "Live exact MeSH queries. The historical map remains sampled.",
            )}
          </p>
        </header>
        <details>
          <summary className="cursor-pointer">
            {tr(
              "Busca livre · inclui registros sem MeSH",
              "Free search · includes records without MeSH",
            )}
          </summary>
          <PubmedIndexSearch />
        </details>
        <details>
          <summary className="cursor-pointer">
            {tr("Cobertura global por período", "Global coverage by period")}
          </summary>
          <div className="space-y-2 py-3">
            {coverage.counts.map((x, i) => (
              <div
                key={x.term}
                className="grid grid-cols-[7rem_1fr_7rem] items-center gap-2 text-sm"
              >
                <span>
                  {i === 0
                    ? tr("Com resumo", "Abstract")
                    : i === 1
                      ? "MEDLINE"
                      : 1910 + i * 10 + "–" + (1919 + i * 10)}
                </span>
                <progress className="w-full" max={coverage.all.total} value={x.total} />
                <span className="text-right">{number(x.total)}</span>
              </div>
            ))}
          </div>
          <p className="text-xs">
            {tr(
              "Períodos de publicação podem se sobrepor. A última década está em curso.",
              "Publication periods can overlap. The last decade is ongoing.",
            )}
          </p>
        </details>
        <form
          className="rounded-xl border p-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (a && c) {
              setSelected(0);
              search.mutate({ data: { a, b: b ?? "", c, cutoff: year } });
            }
          }}
        >
          <div className="grid gap-3 md:grid-cols-3">
            {fields.map((v, i) => (
              <label className="text-sm" key={i}>
                {["A", tr("B · ponte opcional", "B · optional bridge"), "C"][i]}
                <input
                  disabled={search.isPending}
                  className="mt-1 w-full rounded border bg-background p-2"
                  value={v}
                  placeholder={tr("Nome MeSH em inglês ou ID", "English MeSH name or ID")}
                  maxLength={200}
                  list={"mesh-" + i}
                  onChange={(e) => {
                    setFields(fields.map((t, j) => (j === i ? e.target.value : t)));
                    search.reset();
                  }}
                />
                <datalist id={"mesh-" + i}>
                  {v.length >= 2 &&
                    vocab.data?.descriptors
                      .filter(
                        ([id, l]) =>
                          id.startsWith(v.toUpperCase()) ||
                          l.toLowerCase().includes(v.toLowerCase()),
                      )
                      .slice(0, 15)
                      .map(([id, l]) => (
                        <option key={id} value={l}>
                          {id}
                        </option>
                      ))}
                </datalist>
                <span className="text-xs text-muted-foreground">
                  {resolve(v) ??
                    (i === 1 && !v
                      ? tr("Descoberta automática", "Automatic discovery")
                      : tr("Selecione um descritor", "Select a descriptor"))}
                </span>
              </label>
            ))}
          </div>
          <label className="text-sm">
            {tr("Até o ano", "Through year")}{" "}
            <input
              className="w-24 rounded border bg-background p-2"
              type="number"
              required
              min={1800}
              max={new Date().getFullYear()}
              value={year || ""}
              disabled={search.isPending}
              onChange={(e) => {
                setYear(Number(e.target.value));
                search.reset();
              }}
            />
          </label>{" "}
          <Button
            disabled={
              search.isPending || !a || !c || !!(fields[1] && !b) || new Set([a, b, c]).size !== 3
            }
          >
            {search.isPending
              ? tr("Consultando…", "Querying…")
              : tr("Analisar no PubMed", "Analyze on PubMed")}
          </Button>
          <p className="text-xs text-muted-foreground">
            {tr(
              "Deixe B vazio para buscar pontes comuns. Até 30 artigos com resumo por lado, por relevância. As contagens cobrem todos os resultados das consultas. A seleção de pontes é amostral.",
              "Leave B empty to find shared bridges. Up to 30 papers with abstracts per side by relevance. Counts cover all matches. Bridge discovery uses a sample.",
            )}
          </p>
        </form>
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer">
            {tr(
              "Investigar A e C por título e resumo, sem exigir MeSH",
              "Investigate A and C by title and abstract without requiring MeSH",
            )}
          </summary>
          {fields[0]?.trim() &&
          fields[2]?.trim() &&
          fields[0].trim() !== fields[2].trim() &&
          year >= 1800 &&
          year <= new Date().getFullYear() ? (
            <>
              <AiSettingsPanel configuration={cfg.data} />
              <InvestigationPanel
                live
                key={JSON.stringify([fields[0], fields[2], year, language])}
                a={fields[0].trim()}
                c={fields[2].trim()}
                cutoff={year}
                plans={[]}
                language={language}
                ai={ai}
                apiKey={apiKey || undefined}
                ready={ready && !cfg.isPending}
              />
            </>
          ) : (
            tr("Informe dois termos diferentes e o ano.", "Enter two different terms and the year.")
          )}
        </details>
        {(search.isError || vocab.isError) && (
          <p role="alert">
            {tr(
              "Falha de consulta. Tente novamente. Isso não indica ausência de evidência.",
              "Query failed. Retry. This does not imply absent evidence.",
            )}
          </p>
        )}
        {r && (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              {[r.left, r.right, r.direct].map((x, i) => (
                <a
                  key={x.term}
                  className="rounded-xl border p-4 hover:bg-muted"
                  href={"https://pubmed.ncbi.nlm.nih.gov/?term=" + encodeURIComponent(x.term)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="block text-xs">
                    {[r.b ? "A + B" : "A", r.b ? "B + C" : "C", "A + C"][i]} ·{" "}
                    {i < 2 ? tr("com resumo", "with abstracts") : tr("todos", "all")}
                  </span>
                  <strong className="text-2xl">{number(x.total)}</strong> ↗
                </a>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p>
                {r.received}/{r.requested} {tr("artigos recebidos", "papers received")} ·{" "}
                {r.evidence.length} {tr("elegíveis", "eligible")} · {r.direct.at.slice(0, 16)} UTC
              </p>
              <a
                className="underline"
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(JSON.stringify(r, null, 2))
                }
                download="pubmed-graph.json"
              >
                {tr("Exportar consultas e PMIDs", "Export queries and PMIDs")}
              </a>
            </div>
            {!p ? (
              <p>
                {tr(
                  "Sem ponte com dois PMIDs elegíveis por lado nesta amostra. Tente outro intermediário.",
                  "No bridge with two eligible PMIDs per side in this sample. Try another intermediary.",
                )}
              </p>
            ) : (
              <>
                <select
                  className="w-full rounded border bg-background p-3"
                  aria-label="MeSH"
                  value={selected}
                  onChange={(e) => setSelected(+e.target.value)}
                >
                  {r.plans.map((plan, i) => (
                    <option key={i} value={i}>
                      {plan.nodes.map((n) => n.label).join(" → ")}
                    </option>
                  ))}
                </select>
                {p.arms.map((arm, i) => (
                  <details key={i}>
                    <summary className="cursor-pointer">
                      {p.nodes[i]!.label} ↔ {p.nodes[i + 1]!.label} · {arm.length} PMIDs
                    </summary>
                    {arm.map((id) => (
                      <a
                        key={id}
                        target="_blank"
                        rel="noreferrer"
                        className="block p-2 text-sm underline"
                        href={"https://pubmed.ncbi.nlm.nih.gov/" + id + "/"}
                      >
                        {id} · {r.evidence.find((x) => x.pmid === id)?.title}
                      </a>
                    ))}
                  </details>
                ))}
                <AiSettingsPanel configuration={cfg.data} />
                <InvestigationPanel
                  key={JSON.stringify([p, year, language])}
                  live
                  a={r.a}
                  c={r.c}
                  cutoff={r.cutoff}
                  plans={[p]}
                  language={language}
                  ai={ai}
                  apiKey={apiKey || undefined}
                  ready={ready && !cfg.isPending}
                />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
