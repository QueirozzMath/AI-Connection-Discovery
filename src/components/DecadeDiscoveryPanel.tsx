import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAgentSession } from "./AgentSessionProvider";
import { AiSettingsPanel } from "./AiSettingsPanel";
import { InvestigationPanel } from "./InvestigationPanel";
import { useLanguage } from "./LanguageProvider";
import { Button } from "./ui/button";
import { meshVocabulary, type MeshDescriptor } from "../lib/bundled-articles";
import { searchMesh } from "../lib/mesh-search";
import { archiveCatalog } from "../lib/archive-atlas";
import { auditedPeriods, decadeManifest } from "../lib/decade-atlas";
import {
  discoverDecadePaths,
  discoverOpenPaths,
} from "../lib/investigation/decade-discovery.functions";
import {
  checkEvidence,
  generateHypothesis,
  getAiConfiguration,
  verifyHypothesis,
  type HypothesisResult,
  type VerificationResult,
} from "../lib/hypothesis.functions";

function DescriptorInput({
  name,
  initial,
  vocabulary,
  onPick,
}: {
  name: string;
  initial: string;
  vocabulary: MeshDescriptor[] | undefined;
  onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState(initial);
  const [picked, setPicked] = useState(initial);
  const en = useLanguage().language === "en";
  useEffect(() => {
    if (initial && initial !== picked) {
      setPicked(initial);
      setQuery(initial);
    }
  }, [initial]);
  const label = vocabulary?.find(([id]) => id === picked)?.[1];
  const hits =
    !picked && vocabulary && query.trim().length >= 2
      ? searchMesh(vocabulary, query).slice(0, 8)
      : [];
  return (
    <div className="relative">
      <label className="block text-sm font-medium" htmlFor={`decade-term-${name}`}>
        {name}
      </label>
      <input
        id={`decade-term-${name}`}
        className="mt-1 w-full rounded border bg-background p-2"
        placeholder={en ? "Descriptor, synonym or MeSH ID" : "Descritor, sinônimo ou ID MeSH"}
        value={label ?? query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPicked("");
          onPick("");
        }}
      />
      {hits.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-auto rounded border bg-card p-1">
          {hits.map(({ descriptor: [id, text], matchedTerm }) => (
            <li key={id}>
              <button
                type="button"
                className="w-full rounded px-2 py-1 text-left text-sm hover:bg-muted"
                onClick={() => {
                  setPicked(id);
                  setQuery(text);
                  onPick(id);
                }}
              >
                {text} <span className="text-muted-foreground">· {matchedTerm ?? id}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { Badge } from "./ui/badge";
import { HypothesisReport } from "./HypothesisReport";
import { t } from "../lib/ui-language";
import {
  RESEARCH_INTENTS,
  INTENT_LABELS,
  researchIntents,
  type ResearchIntent,
} from "../lib/research-intent";
import { BrainCircuit, Loader2, SearchCheck } from "lucide-react";
import type { DecadePathRef } from "../lib/investigation/decade-discovery.server";

type DiscoveryResult = Awaited<ReturnType<typeof discoverDecadePaths>>;
type Bridge = DiscoveryResult["paths"][number];
const meshId = /^D\d{6,9}$/;
const validId = (id: string) => meshId.test(id);
const format = (n: number, en: boolean) => n.toLocaleString(en ? "en-US" : "pt-BR");

function AuditedReport({
  result,
  bridge,
  intent,
  onAssessment,
}: {
  result: DiscoveryResult;
  bridge: Bridge;
  intent: ResearchIntent;
  onAssessment: (status: "ready" | "expanded" | "pending") => void;
}) {
  const { language } = useLanguage();
  const en = language === "en";
  const tr = (pt: string, eng: string) => (en ? eng : pt);
  const { ai, apiKey } = useAgentSession();
  const cfg = useQuery({
    queryKey: ["ai-configuration"],
    queryFn: () => getAiConfiguration(),
    staleTime: 60000,
  });
  const ready =
    ai.mode === "free" ||
    Boolean(
      ai.model.trim() &&
      (ai.mode === "custom"
        ? cfg.data?.customEndpoints.includes(ai.baseUrl.replace(/\/+$/, ""))
        : apiKey),
    );
  const plan: DecadePathRef = {
    start:
      result.start === archiveCatalog.start && result.end === archiveCatalog.end ? 0 : result.start,
    revision: result.revision,
    path: bridge.nodes.map((n) => n.id),
  };
  const key = JSON.stringify([plan, language, intent]);
  const storageKey = "acd-audited-report:" + key;
  const [saved, setSaved] = useState<{ report?: HypothesisResult; check?: VerificationResult }>(
    () => {
      try {
        return JSON.parse(sessionStorage.getItem(storageKey) || "{}");
      } catch {
        return {};
      }
    },
  );
  const save = (value: typeof saved) => {
    setSaved(value);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {}
  };
  const input = {
    a: result.from.label,
    c: result.to.label,
    cutoffYear: result.end,
    plans: [],
    decadePlan: plan,
    expanded: bridge.nodes.length > 3,
  };
  const evidence = useQuery({
    queryKey: ["audited-evidence", plan],
    queryFn: () => checkEvidence({ data: input }),
    retry: false,
    staleTime: 240000,
  });
  const generate = useMutation({
    mutationFn: () =>
      generateHypothesis({
        data: {
          ...input,
          research_intent: intent,
          intermediaries: bridge.nodes.slice(1, -1).map((n) => n.label),
          prob: Math.max(0, Math.min(1, bridge.score)),
          ai,
          apiKey: ai.mode === "free" ? undefined : apiKey || undefined,
          language,
        },
      }),
    onSuccess: (report) => save({ report }),
  });
  const verify = useMutation({
    mutationFn: () =>
      verifyHypothesis({
        data: {
          a: input.a,
          c: input.c,
          cutoffYear: input.cutoffYear,
          ai,
          apiKey: ai.mode === "free" ? undefined : apiKey || undefined,
          language,
          hypothesis: saved.report!.hypothesis,
          mechanism: saved.report!.mechanism,
          prediction: saved.report!.testable_prediction,
        },
      }),
    onSuccess: (check) => save({ ...saved, check }),
  });
  const assessment = evidence.data;
  useEffect(() => {
    if (assessment) onAssessment(assessment.status);
  }, [assessment]);
  const canGenerate = assessment && assessment.status !== "pending";
  return (
    <>
      <section className="panel space-y-3 p-5">
        <section
          className="space-y-3 rounded-lg border border-border p-4"
          aria-label={tr("Checagem de evidências", "Evidence check")}
        >
          <h3 className="text-sm font-semibold" role="status">
            {evidence.isFetching
              ? tr("Verificando evidências…", "Checking evidence…")
              : canGenerate
                ? tr("Pronta para gerar", "Ready to generate")
                : tr("Evidência pendente", "Evidence pending")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {evidence.isError
              ? tr("A checagem falhou. Tente novamente.", "Evidence check failed. Retry.")
              : (assessment?.reason ??
                tr(
                  "Recuperando artigos PubMed no período selecionado.",
                  "Retrieving PubMed articles in the selected interval.",
                ))}
          </p>
          {assessment?.arms.map((arm, i) => (
            <div key={i} className="border-t border-border pt-2 text-xs">
              <p className="font-medium">
                {arm.from} → {arm.to}
              </p>
              <p className="text-muted-foreground">
                {arm.articles.length} {tr("registros", "records")} ·{" "}
                {arm.articles.filter((x) => x.abstract.length >= 80).length}{" "}
                {tr("com resumo", "with abstract")} · {arm.method}
              </p>
              {arm.error && <p role="alert">{arm.error}</p>}
              <div className="mt-1 flex flex-wrap gap-2">
                {arm.articles.map((p) => (
                  <a
                    key={p.pmid}
                    href={`https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/`}
                    target="_blank"
                    rel="noreferrer"
                    title={p.title}
                    className="text-primary underline"
                  >
                    PMID {p.pmid} ({p.year})
                  </a>
                ))}
              </div>
            </div>
          ))}
          <Button
            size="sm"
            variant="outline"
            disabled={evidence.isFetching}
            onClick={() => void evidence.refetch()}
          >
            {tr("Verificar novamente", "Check again")}
          </Button>
        </section>
        <AiSettingsPanel configuration={cfg.data} />
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!ready || !canGenerate || generate.isPending || evidence.isFetching}
            onClick={() => generate.mutate()}
          >
            {generate.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <BrainCircuit className="size-4" />
            )}
            {generate.isPending
              ? tr("Agentes trabalhando…", "Agents working…")
              : saved.report
                ? tr("Regerar hipótese", "Regenerate hypothesis")
                : tr("Gerar hipótese", "Generate hypothesis")}
          </Button>
          {saved.report &&
            saved.report.decision !== "reject" &&
            result.end < new Date().getFullYear() && (
              <Button
                variant="secondary"
                disabled={!ready || verify.isPending}
                onClick={() => verify.mutate()}
              >
                <SearchCheck className="size-4" />{" "}
                {tr("Verificar no PubMed pós-", "Verify in PubMed after ")}
                {result.end}
              </Button>
            )}
        </div>
        {(generate.isError || verify.isError) && (
          <p role="alert" className="text-sm text-destructive">
            {(generate.error || verify.error)?.message ||
              tr("Falha do provedor. Tente novamente.", "Provider unavailable. Try again.")}
          </p>
        )}
        {saved.check && (
          <p className="text-sm">
            {tr("Veredito na literatura posterior", "Later literature verdict")}:{" "}
            {saved.check.verdict} · {saved.check.n_articles} {tr("artigos", "papers")}
          </p>
        )}
      </section>
      <InvestigationPanel
        a={input.a}
        c={input.c}
        cutoff={result.end}
        key={key}
        language={language}
        ai={ai}
        apiKey={apiKey || undefined}
        ready={ready}
        plans={[]}
        decadePlan={plan}
      />
      {saved.report && (
        <HypothesisReport
          result={saved.report}
          check={saved.check}
          onUpdate={(report) => save({ ...saved, report })}
        />
      )}
    </>
  );
}

export function DecadeDiscoveryPanel({
  initial,
}: {
  initial: { from: number; a: string; c: string; b?: string; cutoff?: number };
}) {
  const { language } = useLanguage(),
    en = language === "en";
  const tr = (pt: string, eng: string) => (en ? eng : pt);
  const fmt = (n: number) => format(n, en);
  const [start, setStart] = useState(
    auditedPeriods.some((p) => p.start === initial.from) ? initial.from : 0,
  );
  const [a, setA] = useState(validId(initial.a) ? initial.a : "D000544");
  const [c, setC] = useState(validId(initial.c) ? initial.c : "");
  const [anchor, setAnchor] = useState(validId(initial.a) ? initial.a : "D000544");
  const [selected, select] = useState("");
  const [maxEdges, setMaxEdges] = useState(2);
  const [frontierOffset, setFrontierOffset] = useState(0);
  const [intent, setIntent] = useState<ResearchIntent | "all">("all");
  const [evidenceFilter, setEvidenceFilter] = useState("all");
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [checking, setChecking] = useState(false);
  const vocab = useQuery({
    queryKey: ["mesh-vocabulary"],
    queryFn: meshVocabulary,
    staleTime: Infinity,
  });
  const config = useQuery({
    queryKey: ["ai-configuration"],
    queryFn: () => getAiConfiguration(),
    staleTime: 60000,
  });
  const lookup = useMemo(
    () => new Map(vocab.data?.descriptors.map((d) => [d[0], d])),
    [vocab.data],
  );
  const label = (id: string) => lookup.get(id)?.[1] ?? id;
  const intentsFor = (ai: string, ci: string) => {
    const toNode = (id: string) => {
      const d = lookup.get(id),
        tree = d?.[2]?.[0] ?? "";
      return { id, label: label(id), tree, cat: tree[0] ?? "" };
    };
    return researchIntents(toNode(ai), toNode(ci));
  };
  const open = useQuery({
    queryKey: ["audited-candidates", start, anchor, frontierOffset],
    queryFn: () => discoverOpenPaths({ data: { start, a: anchor, frontierOffset } }),
    enabled: !!vocab.data && validId(anchor),
    retry: false,
    staleTime: 300000,
  });
  const search = useMutation({ mutationFn: discoverDecadePaths });
  const result = search.data;
  const run = (ai: string, ci: string, b?: string, edges = maxEdges, offset = frontierOffset) => {
    if (!validId(ai) || !validId(ci) || ai === ci) return;
    setA(ai);
    setC(ci);
    setMaxEdges(edges);
    select(b ? [ai, b, ci].join("|") : "");
    search.mutate({
      data: {
        start,
        a: ai,
        c: ci,
        maxEdges: edges,
        frontierOffset: offset,
        preferredBridge: b && validId(b) ? b : undefined,
      },
    });
  };
  useEffect(() => {
    if (validId(initial.a) && validId(initial.c) && initial.a !== initial.c)
      run(initial.a, initial.c, initial.b);
  }, []);
  const bridge = result?.paths.find((p) => p.id === selected) ?? result?.paths[0];
  const statusKey = (ids: string[]) => start + ":" + ids.join("|");
  const paths =
    open.data?.paths.filter(
      (p) =>
        (intent === "all" || intentsFor(p.ids[0]!, p.ids[2]!).includes(intent)) &&
        (evidenceFilter === "all" || (statuses[statusKey(p.ids)] ?? "pending") === evidenceFilter),
    ) ?? [];
  const verifyRecommendations = async () => {
    if (checking) return;
    setChecking(true);
    const end =
      start === 0 ? archiveCatalog.end : auditedPeriods.find((p) => p.start === start)?.end;
    try {
      if (end === undefined) return;
      for (const p of paths.slice(0, 5)) {
        try {
          const assessment = await checkEvidence({
            data: {
              a: label(p.ids[0]!),
              c: label(p.ids[2]!),
              cutoffYear: end,
              plans: [],
              expanded: false,
              decadePlan: { start, revision: decadeManifest.revision, path: p.ids },
            },
          });
          setStatuses((old) => ({ ...old, [statusKey(p.ids)]: assessment.status }));
        } catch {
          setStatuses((old) => ({ ...old, [statusKey(p.ids)]: "pending" }));
        }
      }
    } finally {
      setChecking(false);
    }
  };
  const currentIntent: ResearchIntent =
    intent === "all"
      ? result
        ? (intentsFor(result.from.id, result.to.id)[0] ?? "exploratory")
        : "exploratory"
      : intent;
  return (
    <div data-tour="agents" className="flex h-full min-h-0 flex-col lg:flex-row">
      <aside className="flex w-full shrink-0 flex-col border-b border-border bg-sidebar p-4 lg:h-full lg:w-80 lg:border-b-0 lg:border-r">
        <h1 className="font-display text-lg font-semibold">
          {tr("Agentes de hipótese", "Hypothesis agents")}
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          {tr(
            "Candidatos da rede completa · PubMed",
            "Candidates from the complete network · PubMed",
          )}
        </p>
        <label className="mt-3 block text-xs">
          {tr("Período de publicação", "Publication interval")}
          <select
            className="mt-1 w-full rounded border border-border bg-background p-2"
            value={start}
            onChange={(e) => {
              setStart(Number(e.target.value));
              search.reset();
              select("");
            }}
          >
            <option value={0}>
              {tr("Visão global", "Global overview")} · {archiveCatalog.start}–{archiveCatalog.end}
            </option>
            {auditedPeriods.map((p) => (
              <option key={p.start} value={p.start}>
                {p.start}–{p.end}
              </option>
            ))}
          </select>
        </label>
        <div className="mt-3">
          <DescriptorInput
            name={tr("Conceito de partida", "Starting concept")}
            initial={anchor}
            vocabulary={vocab.data?.descriptors}
            onPick={setAnchor}
          />
        </div>
        <label className="mt-3 block text-xs">
          {tr("Objetivo da pesquisa", "Research objective")}
          <select
            className="mt-1 w-full rounded border border-border bg-background p-2"
            value={intent}
            onChange={(e) => setIntent(e.target.value as typeof intent)}
          >
            <option value="all">{tr("Todos os objetivos", "All objectives")}</option>
            {RESEARCH_INTENTS.map((id) => (
              <option key={id} value={id}>
                {t(INTENT_LABELS[id])}
              </option>
            ))}
          </select>
        </label>
        <label className="mt-3 block text-xs">
          {tr("Fronteira de descoberta", "Discovery frontier")}
          <select
            className="mt-1 w-full rounded border border-border bg-background p-2"
            value={frontierOffset}
            onChange={(e) => setFrontierOffset(Number(e.target.value))}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          size="sm"
          className="mt-2 w-full"
          disabled={!validId(anchor) || !vocab.data || open.isFetching}
          onClick={() => void open.refetch()}
        >
          {open.isFetching
            ? tr("Buscando candidatos…", "Finding candidates…")
            : tr("Atualizar candidatos", "Refresh candidates")}
        </Button>
        <label className="mt-3 block text-xs">
          {tr("Estado das evidências", "Evidence status")}
          <select
            value={evidenceFilter}
            onChange={(e) => setEvidenceFilter(e.target.value)}
            className="mt-1 w-full rounded border border-border bg-background p-2"
          >
            <option value="all">{tr("Todos", "All")}</option>
            <option value="ready">{tr("Pronta para gerar", "Ready to generate")}</option>
            <option value="pending">{tr("Evidência pendente", "Evidence pending")}</option>
          </select>
        </label>
        <Button
          variant="outline"
          size="sm"
          className="mt-2 w-full"
          disabled={checking || !paths.length}
          onClick={() => void verifyRecommendations()}
        >
          {checking
            ? tr("Verificando recomendações…", "Checking recommendations…")
            : tr("Verificar 5 recomendações", "Check 5 recommendations")}
        </Button>
        <p className="mt-3 text-xs text-muted-foreground">
          {open.data
            ? fmt(open.data.candidateCount) +
              " " +
              tr("candidatos nesta fronteira", "candidates in this frontier")
            : tr(
                "Selecione um conceito para buscar conexões inéditas no recorte.",
                "Select a concept to search for unobserved connections.",
              )}
        </p>
        <div className="mt-3 max-h-[40vh] min-h-24 flex-1 overflow-y-auto rounded-lg border border-border lg:max-h-none">
          {open.isFetching && (
            <p className="p-3 text-xs text-muted-foreground">
              {tr("Consultando vizinhanças completas…", "Retrieving complete neighborhoods…")}
            </p>
          )}
          {open.isError && (
            <p role="alert" className="p-3 text-xs text-destructive">
              {tr(
                "Não foi possível carregar candidatos. Tente novamente.",
                "Could not load candidates. Retry.",
              )}
            </p>
          )}
          {!open.isFetching && open.data && !paths.length && (
            <p className="p-3 text-xs text-muted-foreground">
              {tr(
                "Nenhum candidato neste filtro. Experimente outra fronteira.",
                "No candidates for this filter. Try another frontier.",
              )}
            </p>
          )}
          <ul className="divide-y divide-border">
            {paths.map((p, i) => (
              <li key={p.ids.join("|")}>
                <button
                  className={`w-full px-3 py-2.5 text-left text-xs hover:bg-secondary ${a === p.ids[0] && c === p.ids[2] ? "bg-secondary" : ""}`}
                  onClick={() => run(p.ids[0]!, p.ids[2]!, p.ids[1]!, 2)}
                >
                  <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
                    <span>#{i + 1}</span>
                    <span className="text-primary">
                      {tr("escore", "score")} {p.score.toPrecision(3)}
                    </span>
                  </div>
                  <p className="mt-1 leading-snug">
                    {label(p.ids[0]!)} ⇢ {label(p.ids[2]!)}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {label(p.ids[1]!)} · {p.supports.map(fmt).join(" / ")}
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {statuses[statusKey(p.ids)] === "ready"
                      ? tr("Pronta para gerar", "Ready to generate")
                      : tr("Evidência pendente", "Evidence pending")}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4 lg:p-6">
        <div className="mx-auto max-w-3xl space-y-5">
          <section className="panel p-5">
            <h2 className="font-display text-lg font-semibold">
              {tr("Par a investigar", "Pair to investigate")}
            </h2>
            <form
              className="mt-3 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(a, c);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <DescriptorInput
                  name="A"
                  initial={a}
                  vocabulary={vocab.data?.descriptors}
                  onPick={(id) => {
                    setA(id);
                    search.reset();
                  }}
                />
                <DescriptorInput
                  name="C"
                  initial={c}
                  vocabulary={vocab.data?.descriptors}
                  onPick={(id) => {
                    setC(id);
                    search.reset();
                  }}
                />
              </div>
              <Button
                size="sm"
                disabled={!validId(a) || !validId(c) || a === c || search.isPending}
              >
                {search.isPending
                  ? tr("Buscando pontes…", "Finding bridges…")
                  : tr("Encontrar pontes", "Find bridges")}
              </Button>
            </form>
            {search.isError && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {tr(
                  "Falha na consulta da rede. Tente novamente.",
                  "Graph query failed. Try again.",
                )}
              </p>
            )}
            {result && (
              <div className="mt-4 space-y-3 border-t border-border pt-4">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">
                    {result.directCooccurrence === 0
                      ? tr("Conexão não observada no recorte", "Connection unobserved in interval")
                      : fmt(result.directCooccurrence) +
                        " " +
                        tr("coocorrências diretas", "direct co-occurrences")}
                  </Badge>
                  <Badge variant="outline">
                    {result.start}–{result.end}
                  </Badge>
                </div>
                <h2 className="font-display text-xl font-semibold">
                  {result.from.label} ⇢ {result.to.label}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {fmt(result.bridgeCount)} {tr("pontes A–B–C elegíveis", "eligible A–B–C bridges")}{" "}
                  · {fmt(result.pathCount)} {tr("caminhos encontrados", "paths found")}
                </p>
                {bridge && (
                  <label className="block text-sm">
                    {tr("Conceitos-ponte", "Bridge concepts")}
                    <select
                      className="mt-1 w-full rounded border border-border bg-background p-2"
                      value={bridge.id}
                      onChange={(e) => select(e.target.value)}
                    >
                      {result.paths.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nodes.map((n) => n.label).join(" → ")} ·{" "}
                          {p.supports.map(fmt).join(" / ")}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={search.isPending}
                    onClick={() => {
                      const next = result.maxEdges === 2 ? 4 : 2;
                      setMaxEdges(next);
                      run(a, c, undefined, next);
                    }}
                  >
                    {result.maxEdges === 2
                      ? tr(
                          "Explorar caminhos com 3 ou 4 ligações",
                          "Explore paths with 3 or 4 edges",
                        )
                      : tr("Voltar a A–B–C", "Back to A–B–C")}
                  </Button>
                  {result.maxEdges > 2 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => run(a, c, undefined, result.maxEdges, frontierOffset)}
                    >
                      {tr("Explorar fronteira selecionada", "Explore selected frontier")}
                    </Button>
                  )}
                </div>
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">
                    {tr(
                      "Comparação com o limite visual de 160",
                      "Comparison with 160 visual limit",
                    )}
                  </summary>
                  <p className="mt-2">
                    {tr("Pontes completas", "Full bridges")}: {fmt(result.ablation.full)} ·{" "}
                    {tr("reduzidas", "reduced")}: {fmt(result.ablation.visual)} ·{" "}
                    {tr("perdidas", "lost")}: {fmt(result.ablation.lost)}
                  </p>
                </details>
                {!bridge && (
                  <p className="text-sm text-muted-foreground">
                    {tr(
                      "Nenhum caminho elegível encontrado nesta busca.",
                      "No eligible path found in this search.",
                    )}
                  </p>
                )}
              </div>
            )}
            {!result && (
              <p className="mt-3 text-xs text-muted-foreground">
                {tr(
                  "Escolha uma recomendação à esquerda ou selecione dois descritores.",
                  "Choose a recommendation on the left or select two descriptors.",
                )}
              </p>
            )}
          </section>
          {result && bridge ? (
            <AuditedReport
              key={JSON.stringify([
                result.start,
                result.revision,
                bridge.id,
                language,
                currentIntent,
              ])}
              result={result}
              bridge={bridge}
              intent={currentIntent}
              onAssessment={(status) =>
                setStatuses((old) => ({
                  ...old,
                  [statusKey(bridge.nodes.map((n) => n.id))]: status,
                }))
              }
            />
          ) : (
            <section className="panel p-5">
              <AiSettingsPanel configuration={config.data} />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
