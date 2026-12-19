import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLanguage } from "./LanguageProvider";
import { useAgentSession } from "./AgentSessionProvider";
import { AiSettingsPanel } from "./AiSettingsPanel";
import { InvestigationPanel } from "./InvestigationPanel";
import { mapCatalog } from "../lib/map-api.functions";
import { engineConcepts, discoverEnginePaths } from "../lib/investigation/discovery.functions";
import type {
  DiscoveryResult,
  DiscoveryTerm,
  DiscoveryPlan,
  EnginePlanRef,
} from "../lib/investigation/engine-types";
import { getAiConfiguration } from "../lib/hypothesis.functions";
import { Button } from "./ui/button";

function ConceptPicker({
  label,
  cutoff,
  revision,
  selected,
  onSelect,
  disabled,
  language,
}: {
  label: string;
  cutoff: number;
  revision: string;
  selected: DiscoveryTerm | null;
  onSelect: (term: DiscoveryTerm | null) => void;
  disabled: boolean;
  language: "pt" | "en";
}) {
  const en = language === "en";
  const [query, setQuery] = useState(selected?.label ?? "");
  const lookup = useMutation({ mutationFn: engineConcepts });
  return (
    <div className="min-w-0 space-y-2">
      <label className="block text-sm font-medium">
        {label}
        <input
          className="mt-1 w-full rounded border border-border bg-background px-3 py-2"
          value={query}
          maxLength={200}
          disabled={disabled || lookup.isPending}
          onChange={(e) => {
            setQuery(e.target.value);
            if (selected) onSelect(null);
            lookup.reset();
          }}
          placeholder={en ? "MeSH label or ID" : "Nome MeSH ou ID"}
        />
      </label>
      <Button
        size="sm"
        variant="outline"
        disabled={disabled || !query.trim() || lookup.isPending}
        onClick={() => lookup.mutate({ data: { query: query.trim(), cutoff, revision } })}
      >
        {lookup.isPending
          ? en
            ? "Searching…"
            : "Buscando…"
          : en
            ? "Find concept"
            : "Buscar conceito"}
      </Button>
      {selected && (
        <p className="text-xs text-primary">
          {selected.label} · {selected.id} · {selected.evidenceArticles.toLocaleString()}{" "}
          {en ? "eligible articles" : "artigos elegíveis"}
        </p>
      )}
      {lookup.isError && (
        <p role="alert" className="text-xs text-destructive">
          {en ? "Concept lookup failed. Retry." : "Falha ao buscar conceitos. Tente novamente."}
        </p>
      )}
      {lookup.data && !selected && (
        <div className="max-h-48 overflow-auto divide-y rounded border border-border">
          {lookup.data.items.map((t) => (
            <button
              key={t.id}
              type="button"
              className="w-full p-2 text-left text-sm hover:bg-secondary"
              disabled={disabled}
              onClick={() => {
                onSelect(t);
                setQuery(t.label);
                lookup.reset();
              }}
            >
              {t.label}{" "}
              <span className="text-xs text-muted-foreground">
                · {t.id} · {t.evidenceArticles}
              </span>
            </button>
          ))}
          {!lookup.data.items.length && (
            <p className="p-2 text-xs text-muted-foreground">
              {en ? "No matching indexed concept." : "Nenhum conceito indexado correspondente."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function EngineDiscoveryPanel() {
  const { language } = useLanguage();
  const en = language === "en";
  const tr = (pt: string, enText: string) => (en ? enText : pt);
  const catalog = useQuery({
    queryKey: ["discovery-catalog"],
    queryFn: () => mapCatalog(),
    staleTime: 30000,
  });
  const cfg = useQuery({
    queryKey: ["ai-configuration"],
    queryFn: () => getAiConfiguration(),
    staleTime: 60000,
  });
  const { ai, apiKey } = useAgentSession();
  const [year, setYear] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<DiscoveryTerm | null>(null);
  const [target, setTarget] = useState<DiscoveryTerm | null>(null);
  const [closed, setClosed] = useState(false);
  const [maxHops, setMaxHops] = useState(4);
  const [novelOnly, setNovelOnly] = useState(true);
  const [selected, setSelected] = useState<DiscoveryPlan | null>(null);
  const [retrieval, setRetrieval] = useState<EnginePlanRef["retrieval"]>("lexical");
  const [scope, setScope] = useState<EnginePlanRef["scope"]>("text");
  const discovery = useMutation({
    mutationFn: discoverEnginePaths,
    onSuccess: (r) => setSelected(r.candidates[0]?.plans[0] ?? null),
  });
  const reset = () => {
    discovery.reset();
    setSelected(null);
  };
  const data = catalog.data;
  const cutoff = year ?? data?.end ?? 2026;
  const revision = data?.revision ?? "";
  const result: DiscoveryResult | undefined = discovery.data;
  const ready =
    ai.mode === "free" ||
    Boolean(
      ai.model.trim() &&
      (ai.mode === "custom"
        ? cfg.data?.customEndpoints.includes(ai.baseUrl.replace(/\/+$/, ""))
        : apiKey),
    );
  const invalidYear =
    !data || !Number.isInteger(cutoff) || cutoff < data.start || cutoff > data.end;
  const busy = discovery.isPending;
  const active = result && selected && result.revision === revision && result.cutoff === cutoff;
  const enginePlan: EnginePlanRef | undefined = active
    ? {
        revision: result.revision,
        path: selected.nodes.map((n) => n.id),
        novelOnly: result.novelOnly,
        retrieval,
        scope,
      }
    : undefined;
  const launch = () => {
    if (!anchor || invalidYear || busy || (closed && (!target || target.id === anchor.id))) return;
    setSelected(null);
    discovery.mutate({
      data: {
        a: anchor.id,
        ...(closed && target ? { c: target.id } : {}),
        cutoff,
        revision,
        maxHops,
        novelOnly,
      },
    });
  };
  return (
    <div className="h-full overflow-auto p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <header>
          <h1 className="font-display text-xl font-semibold">
            {tr("Descoberta pelo corpus conectado", "Connected corpus discovery")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr(
              "Encontre caminhos de 2 a 4 conexões com suporte bibliográfico na versão atual do Knowledge Engine.",
              "Find 2–4 edge paths with bibliographic support in the connected Knowledge Engine revision.",
            )}
          </p>
        </header>
        {!data || !data.temporalBasis ? (
          <section className="panel p-4" role="status">
            <p>
              {catalog.isPending
                ? tr("Verificando a conexão…", "Checking connection…")
                : tr(
                    "Conecte a API do Scientific Knowledge Engine para usar esta modalidade. Nenhum corpus legado será usado automaticamente.",
                    "Connect the Scientific Knowledge Engine API to use this mode. The legacy corpus will not be substituted.",
                  )}
            </p>
            <Button
              className="mt-2"
              variant="outline"
              size="sm"
              onClick={() => void catalog.refetch()}
            >
              {tr("Verificar conexão", "Check connection")}
            </Button>
          </section>
        ) : (
          <>
            <section className="panel space-y-4 p-4">
              <p className="text-sm text-muted-foreground">
                {data.records?.toLocaleString() ?? data.articles.toLocaleString()}{" "}
                {tr("registros", "records")} · {tr("revisão", "revision")} {revision.slice(0, 12)} ·{" "}
                {data.baselineComplete
                  ? tr("baseline completo", "complete baseline")
                  : tr("recorte parcial do PubMed", "partial PubMed sample")}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm">
                  {tr("Ano de corte", "Publication cutoff")}
                  <input
                    type="number"
                    min={data.start}
                    max={data.end}
                    value={cutoff}
                    disabled={busy}
                    onChange={(e) => {
                      setYear(Number(e.target.value));
                      setAnchor(null);
                      setTarget(null);
                      reset();
                    }}
                    className="mt-1 block w-full rounded border border-border bg-background p-2"
                  />
                </label>
                <label className="text-sm">
                  {tr("Tipo de descoberta", "Discovery type")}
                  <select
                    value={closed ? "closed" : "open"}
                    disabled={busy}
                    onChange={(e) => {
                      setClosed(e.target.value === "closed");
                      setTarget(null);
                      reset();
                    }}
                    className="mt-1 block w-full rounded border border-border bg-background p-2"
                  >
                    <option value="open">
                      {tr("Explorar destinos (A → ?)", "Explore targets (A → ?)")}
                    </option>
                    <option value="closed">
                      {tr("Investigar par (A → C)", "Investigate pair (A → C)")}
                    </option>
                  </select>
                </label>
                <label className="text-sm">
                  {tr("Máximo de conexões", "Maximum edges")}
                  <select
                    value={maxHops}
                    disabled={busy}
                    onChange={(e) => {
                      setMaxHops(Number(e.target.value));
                      reset();
                    }}
                    className="mt-1 block w-full rounded border border-border bg-background p-2"
                  >
                    {[2, 3, 4].map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {!invalidYear && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <ConceptPicker
                    key={`a:${revision}:${cutoff}`}
                    label={tr("Conceito inicial (A)", "Starting concept (A)")}
                    cutoff={cutoff}
                    revision={revision}
                    selected={anchor}
                    onSelect={(t) => {
                      setAnchor(t);
                      reset();
                    }}
                    disabled={busy}
                    language={language}
                  />
                  {closed && (
                    <ConceptPicker
                      key={`c:${revision}:${cutoff}`}
                      label={tr("Conceito de destino (C)", "Target concept (C)")}
                      cutoff={cutoff}
                      revision={revision}
                      selected={target}
                      onSelect={(t) => {
                        setTarget(t);
                        reset();
                      }}
                      disabled={busy}
                      language={language}
                    />
                  )}
                </div>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={novelOnly}
                  disabled={busy}
                  onChange={(e) => {
                    setNovelOnly(e.target.checked);
                    reset();
                  }}
                />
                {tr(
                  "Excluir pares com coocorrência direta neste recorte antes do corte",
                  "Exclude directly coindexed pairs in this sample before cutoff",
                )}
              </label>
              <Button
                disabled={
                  invalidYear || !anchor || busy || (closed && (!target || target.id === anchor.id))
                }
                onClick={launch}
              >
                {busy
                  ? tr("Explorando grafo…", "Exploring graph…")
                  : tr("Descobrir caminhos", "Discover paths")}
              </Button>
              <p className="text-xs text-muted-foreground">
                {tr(
                  "Busca limitada e ranking estrutural, não probabilidade ou prova de ineditismo. Cada conexão exige pelo menos dois PMIDs elegíveis.",
                  "Bounded search and structural ranking, not probability or proof of novelty. Every edge requires at least two eligible PMIDs.",
                )}
              </p>
              {discovery.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {tr(
                    "Descoberta indisponível. Verifique a conexão e a versão do corpus; nenhum caminho antigo foi substituído.",
                    "Discovery unavailable. Check connection and revision; no legacy path substituted.",
                  )}
                </p>
              )}
            </section>
            {result && (
              <section className="panel space-y-3 p-4">
                <h2 className="font-semibold">
                  {tr("Caminhos candidatos", "Candidate paths")} · {result.candidates.length}
                </h2>
                {!result.candidates.length && (
                  <p role="status" className="text-sm">
                    {result.status === "directly-observed-in-corpus"
                      ? tr(
                          `O par já coocorre ${result.directCooccurrence} vezes no recorte. Desative a exclusão para investigar.`,
                          `The pair already co-occurs ${result.directCooccurrence} times in this sample. Disable exclusion to investigate.`,
                        )
                      : tr(
                          "Nenhum caminho passou pelos limites e critérios da busca. Isso não prova ausência de relação.",
                          "No path met the bounded search and eligibility criteria. This is not proof that no relationship exists.",
                        )}
                  </p>
                )}
                {result.candidates.map((candidate) => (
                  <div
                    key={candidate.target.id}
                    className="rounded-lg border border-border p-3 space-y-2"
                  >
                    <h3 className="font-medium">
                      {result.anchor.label} ↔ {candidate.target.label}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {candidate.directCooccurrence}{" "}
                      {tr("coocorrências diretas no recorte", "direct cooccurrences in sample")}
                    </p>
                    {candidate.plans.map((plan) => {
                      const key = plan.nodes.map((n) => n.id).join("/");
                      const isSelected = selected?.nodes.map((n) => n.id).join("/") === key;
                      return (
                        <button
                          key={key}
                          onClick={() => setSelected(plan)}
                          aria-pressed={isSelected}
                          className={`block w-full rounded-md border p-3 text-left ${isSelected ? "border-primary bg-primary/5" : "border-border hover:bg-secondary"}`}
                        >
                          <div className="flex flex-wrap items-center gap-1 text-sm font-medium">
                            {plan.nodes.map((n, i) => (
                              <span key={n.id}>
                                {i > 0 && <span className="mr-1 text-muted-foreground">→</span>}
                                {n.label}
                              </span>
                            ))}
                          </div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {tr("Escore estrutural", "Structural score")} {plan.score.toFixed(3)} ·{" "}
                            {plan.distinctPmids} PMIDs ·{" "}
                            {tr("suporte por conexão", "support per edge")}:{" "}
                            {plan.edgeMetrics.map((e) => e.support).join(" / ")}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </section>
            )}
            {active && enginePlan && (
              <section className="space-y-3">
                <div className="panel space-y-3 p-4">
                  <h2 className="font-semibold">
                    {tr("Configurar comparação controlada", "Configure controlled comparison")}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {tr(
                      "O caminho é revalidado no servidor. Ambos os agentes recebem o mesmo corpus, ano, modo de recuperação e orçamento; o agente textual não recebe o caminho do grafo.",
                      "The server revalidates the path. Both agents use the same corpus, cutoff, retrieval and budget; the text agent does not receive the graph path.",
                    )}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm">
                      {tr("Ranking de evidências", "Evidence ranking")}
                      <select
                        className="mt-1 block w-full rounded border p-2 bg-background"
                        value={retrieval}
                        onChange={(e) => setRetrieval(e.target.value as EnginePlanRef["retrieval"])}
                      >
                        <option value="lexical">BM25</option>
                        <option value="hybrid">BM25 + LSA</option>
                        <option value="scan">
                          {tr("Varredura (referência, mais lenta)", "Scan (reference, slower)")}
                        </option>
                      </select>
                    </label>
                    <label className="text-sm">
                      {tr("Escopo compartilhado", "Shared retrieval scope")}
                      <select
                        className="mt-1 block w-full rounded border p-2 bg-background"
                        value={scope}
                        onChange={(e) => setScope(e.target.value as EnginePlanRef["scope"])}
                      >
                        <option value="text">
                          {tr(
                            "Apenas texto (controle científico)",
                            "Text only (scientific control)",
                          )}
                        </option>
                        <option value="mesh">
                          {tr("Texto + MeSH (exploração)", "Text + MeSH (exploration)")}
                        </option>
                      </select>
                    </label>
                  </div>
                  <AiSettingsPanel configuration={cfg.data} />
                </div>
                <InvestigationPanel
                  key={JSON.stringify([enginePlan, cutoff, language])}
                  a={selected.nodes[0]!.label}
                  c={selected.nodes.at(-1)!.label}
                  cutoff={cutoff}
                  plans={[selected]}
                  enginePlan={enginePlan}
                  language={language}
                  ai={ai}
                  apiKey={apiKey || undefined}
                  ready={ready && !cfg.isPending}
                />
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
