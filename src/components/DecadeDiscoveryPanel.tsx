import { Registry } from "./Registry";
import { register } from "../lib/preregistration";
import { methodCount } from "../lib/candidate-priority";
type Mode = false | "general" | "science";
import { HistoryAudit } from "./HistoryAudit";
import { reading } from "../lib/claim-audit";
import { RetroResults } from "./RetroResults";
let aliasLookup: ReturnType<typeof meshIndex> | undefined;
async function screenNli(data: EvidenceAssessment, enabled: Mode) {
  try {
    const index = (aliasLookup ??= meshIndex((await meshVocabulary()).descriptors));
    data = { ...data, arms: data.arms.map((a) => withAliases(a, index)) };
  } catch {
    /* Canonical labels remain usable during vocabulary outages. */
  }
  if (!enabled) return data;
  try {
    const { inferEdges } = await import("../lib/scientific-nli");
    return await inferEdges(data, undefined, enabled === "science");
  } catch {
    return { ...data, nliFailed: true };
  }
}
import { edgeFindings, labels, meshIndex, withAliases } from "../lib/edge-findings";
import { compareEvidence, evidenceRank, placement } from "../lib/discovery-ranking";
import type { EvidenceAssessment } from "../lib/evidence";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAgentSession } from "./AgentSessionProvider";
import { AiSettingsPanel } from "./AiSettingsPanel";
import { InvestigationPanel } from "./InvestigationPanel";
import { useLanguage } from "./LanguageProvider";
import { Button } from "./ui/button";
import { Progress } from "./ui/progress";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "./ui/select";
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
  nli,
  focus,
  result,
  bridge,
  bridgeRank,
  intent,
  onAssessment,
  onExpand,
  expanding,
}: {
  nli: Mode;
  focus: boolean;
  result: DiscoveryResult;
  bridge: Bridge;
  bridgeRank: string;
  intent: ResearchIntent;
  onAssessment: (assessment: EvidenceAssessment) => void;
  onExpand: () => void;
  expanding: boolean;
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
    start: result.periodKey,
    revision: result.revision,
    path: bridge.nodes.map((n) => n.id),
  };
  const key = JSON.stringify(["cumulative", plan, language, intent]);
  const storageKey = "acd-audited-report:" + key;
  const [saved, setSaved] = useState<{
    report?: HypothesisResult;
    check?: VerificationResult;
    receipt?: { created: string; sha256: string; id: string };
  }>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || "{}");
    } catch {
      return {};
    }
  });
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
    queryKey: ["audited-evidence", plan, nli],
    queryFn: async () => screenNli(await checkEvidence({ data: input }), nli),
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
  const [searchTerms, setSearchTerms] = useState("");
  const verify = useMutation({
    mutationFn: async () => {
      const terms = [
        ...new Set([
          ...searchTerms
            .split(",")
            .map((term) => term.trim())
            .filter(Boolean),
          ...bridge.nodes.slice(1, -1).map((node) => node.label),
        ]),
      ]
        .slice(0, 4)
        .map((term) => term.slice(0, 160));
      const report = saved.report!;
      const receipt = await register({
        cutoff: input.cutoffYear,
        revision: plan.revision,
        path: plan.path,
        labels: bridge.nodes.map((n) => n.label),
        hypothesis: report.hypothesis,
        mechanism: report.mechanism,
        prediction: report.testable_prediction,
        terms,
        references: report.references,
        model: nli || "rules",
        selection: focus ? "focus" : "original",
        pmids: assessment?.arms.map((a) => a.articles.map((p) => p.pmid)) ?? [],
      }).catch(() => {
        throw Error(
          tr(
            "Não foi possível salvar o registro local. A busca não foi iniciada.",
            "Local registration failed. Search was not started.",
          ),
        );
      });
      const check = await verifyHypothesis({
        data: {
          a: input.a,
          c: input.c,
          cutoffYear: input.cutoffYear,
          ai,
          apiKey: ai.mode === "free" ? undefined : apiKey || undefined,
          language,
          hypothesis: receipt.snapshot.hypothesis,
          mechanism: receipt.snapshot.mechanism,
          prediction: receipt.snapshot.prediction,
          searchTerms: receipt.snapshot.terms,
        },
      });
      if (nli && check.later) {
        for (const f of check.later.findings) {
          if (!f.claim || (f.kind !== "support" && f.kind !== "contradiction")) continue;
          try {
            const { checkClaim } = await import("../lib/scientific-nli");
            const result = reading(await checkClaim(f.excerpt, f.claim, nli === "science"));
            f.crossCheck =
              result === "uncertain"
                ? "uncertain"
                : (result === "support") === (f.kind === "support")
                  ? "agrees"
                  : "disputed";
          } catch {
            f.crossCheck = "unavailable";
          }
        }
      }
      return {
        report,
        check,
        receipt: { id: receipt.id, sha256: receipt.sha256, created: receipt.created },
      };
    },
    onSuccess: (value) => save(value),
  });
  const assessment: EvidenceAssessment | undefined = evidence.data;
  useEffect(() => {
    if (assessment) onAssessment(assessment);
  }, [assessment]);
  const canGenerate = assessment && assessment.status !== "pending";
  return (
    <>
      <section className="panel p-5">
        <PairHeading
          a={result.from.label}
          c={result.to.label}
          intermediaries={bridge.nodes.slice(1, -1).map((n) => n.label)}
          intent={intent}
        />
        <p className="mt-3 text-sm font-medium">
          {tr("Caminho", "Path")} {bridgeRank}
        </p>
        {bridge.supports.map((count, i) => (
          <p className="text-sm" key={i}>
            {bridge.nodes[i]!.label} → {bridge.nodes[i + 1]!.label} · {format(count, en)}{" "}
            {tr("coocorrências", "co-occurrences")}
          </p>
        ))}
        <section
          className="mt-4 space-y-3 rounded-lg border border-border p-4"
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
          <EvidenceThreshold />
          {nli && assessment && (
            <p className="text-xs" role="status">
              {assessment.nliFailed
                ? tr("Modelo indisponível. Triagem por regras.", "Model unavailable. Using rules.")
                : tr("Resumos processados por NLI", "Abstracts processed by NLI") +
                  " · " +
                  assessment.arms.flatMap((a) => a.articles).filter((p) => p.nli).length +
                  " · " +
                  tr("Demais registros por regras", "Remaining records use rules")}
            </p>
          )}
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">
              {tr("Como interpretar o apoio", "How to read support")}
            </summary>
            <p>
              {tr(
                "Triagem automática por regras em resumos e trechos abertos em inglês. A ligação representa associação, inclusive inversa. Resultado nulo reduz a prioridade menos que refutação explícita. Menções não pontuam. A ligação mais fraca pesa 80% e a média pesa 20%, com ajustes por repetição de PMIDs, falhas e extensão do caminho. A geração continua disponível pelo limiar documental mesmo sem apoio direto.",
                "Rule-based screening of English abstracts and open passages. Inverse associations count as links. Null findings weigh less against a link than explicit rebuttals. Mentions earn no points. The weakest link weighs 80% and the mean 20%, adjusted for duplicate PMIDs, failed searches and length. Generation uses the document threshold even without direct support.",
              )}
            </p>
            <p>
              {tr(
                "Pesos exploratórios por desenho (PubMed ou MeSH). Meta-análise 1,4 · revisão sistemática ou ensaio randomizado 1,3 · ensaio clínico 1,15 · observacional 1 · animal 0,8 · indeterminado 0,75 · revisão narrativa 0,65 · caso 0,5. Confira o contexto e possíveis vieses. A triagem pode perder sinônimos e não estabelece causalidade.",
                "Exploratory design weights (PubMed or MeSH). Meta-analysis 1.4 · systematic review or randomized trial 1.3 · clinical trial 1.15 · observational 1 · animal 0.8 · unknown 0.75 · narrative review 0.65 · case 0.5. Check context and bias. Screening may miss synonyms and cannot establish causality.",
              )}
            </p>
          </details>
          {assessment?.arms.map((arm, i) => (
            <div key={i} className="border-t border-border pt-2 text-xs">
              <p className="font-medium">
                {arm.from} → {arm.to}
              </p>
              <p className="text-muted-foreground">
                {arm.articles.length} {tr("registros", "records")} ·{" "}
                {arm.articles.filter((x) => x.abstract.length >= 80).length}{" "}
                {tr("com resumo", "with abstract")} · {arm.articles.filter((x) => x.body).length}{" "}
                {tr("com trechos de texto integral", "with full-text passages")} · {arm.method}
              </p>
              {arm.error && <p role="alert">{arm.error}</p>}
              <details className="my-2">
                <summary className="cursor-pointer font-medium text-primary">
                  {tr("Apoio direto", "Direct support")} · {edgeFindings(arm).count}{" "}
                  {tr("PMIDs · Conferir estudos e trechos", "PMIDs · Review studies and excerpts")}
                </summary>
                {edgeFindings(arm).rows.map((row) => {
                  const article = arm.articles.find((p) => p.pmid === row.pmid)!;
                  return (
                    <div key={row.pmid} className="mt-2 rounded border p-3 space-y-1">
                      <p className="font-semibold">
                        {row.name[en ? 1 : 0]} · {labels[row.verdict][en ? 1 : 0]}{" "}
                        {row.weight === 0 && tr("(sem peso)", "(unweighted)")}
                      </p>
                      <a
                        className="text-primary underline"
                        href={`https://pubmed.ncbi.nlm.nih.gov/${row.pmid}/`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        PMID {row.pmid} ({article.year}) · {article.title}
                      </a>
                      <p className="text-muted-foreground">
                        {article.europe
                          ? "Europe PMC"
                          : article.abstract
                            ? "PubMed"
                            : tr("Sem resumo", "No abstract")}
                        {article.pmcid && (
                          <a
                            className="ml-2 underline"
                            target="_blank"
                            rel="noreferrer"
                            href={`https://europepmc.org/articles/${article.pmcid}`}
                          >
                            {tr("Texto aberto", "Open text")} · {article.pmcid}
                          </a>
                        )}
                      </p>
                      {article.nli && (
                        <div className="rounded bg-secondary p-2">
                          <p>{article.nli.claim}</p>
                          <p>
                            NLI · {article.nli.label} · {(100 * article.nli.score).toFixed(1)}%{" "}
                            {tr("(saída do modelo, sem calibração)", "(uncalibrated model output)")}
                          </p>
                          {!Object.values(row.excerpts).includes(article.nli.premise) && (
                            <blockquote>“{article.nli.premise}”</blockquote>
                          )}
                        </div>
                      )}
                      {Object.entries(row.excerpts).map(([kind, quote]) => (
                        <blockquote key={kind} className="border-l-2 pl-2 leading-relaxed">
                          {article.body &&
                          quote?.split(" […] ").some((part) => article.body?.includes(part))
                            ? "PMC · "
                            : ""}
                          “{quote}”
                        </blockquote>
                      ))}
                    </div>
                  );
                })}
              </details>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={evidence.isFetching}
              onClick={() => void evidence.refetch()}
            >
              {tr("Verificar novamente", "Check again")}
            </Button>
            <Button size="sm" variant="outline" disabled={expanding} onClick={onExpand}>
              {result.maxEdges === 2
                ? tr("Explorar caminhos com 3 ou 4 ligações", "Explore paths with 3 or 4 edges")
                : tr("Voltar a A–B–C", "Back to A–B–C")}
            </Button>
          </div>
        </section>
        <AiSettingsPanel hypothesis configuration={cfg.data} />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            disabled={
              !ready ||
              !canGenerate ||
              generate.isPending ||
              verify.isPending ||
              evidence.isFetching
            }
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
          {saved.report && saved.report.decision !== "reject" && !saved.report.bibliometric && (
            <Button
              variant="secondary"
              disabled={!ready || verify.isPending || generate.isPending}
              onClick={() => verify.mutate()}
            >
              <SearchCheck className="size-4" />{" "}
              {verify.isPending
                ? tr("Verificando…", "Checking…")
                : tr("Registrar e verificar pós-corte", "Register and verify")}
            </Button>
          )}
        </div>
        {(generate.isError || verify.isError) && (
          <p role="alert" className="text-sm text-destructive">
            {(generate.error || verify.error)?.message ||
              tr("Falha do provedor. Tente novamente.", "Provider unavailable. Try again.")}
          </p>
        )}
        {saved.report && saved.report.decision !== "reject" && !saved.report.bibliometric && (
          <label className="mt-3 block text-sm">
            {tr(
              "Termos do mecanismo ou sinônimos para a busca, separados por vírgula (opcional)",
              "Mechanism terms or synonyms for the search, separated by commas (optional)",
            )}
            <input
              value={searchTerms}
              onChange={(event) => setSearchTerms(event.target.value)}
              maxLength={640}
              className="mt-1 w-full rounded border bg-background p-2"
            />
          </label>
        )}
        {saved.receipt && (
          <p className="mt-2 break-all text-xs">
            {tr("Registro pré-busca", "Pre-search record")} · {saved.receipt.created} · SHA-256{" "}
            {saved.receipt.sha256}
          </p>
        )}
        {saved.check && !saved.check.later && (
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
          onUpdate={(report) =>
            save(
              report.hypothesis === saved.report?.hypothesis &&
                report.mechanism === saved.report.mechanism &&
                report.testable_prediction === saved.report.testable_prediction
                ? { ...saved, report }
                : { report },
            )
          }
        />
      )}
    </>
  );
}

function EvidenceThreshold() {
  const en = useLanguage().language === "en";
  return (
    <p className="text-[11px] text-muted-foreground">
      {en
        ? "Experimental threshold: 2 distinct PMIDs with abstract per edge. This does not guarantee mechanistic support. Expanded paths require additional review."
        : "Limiar experimental: 2 PMIDs distintos com resumo por ligação. Não é garantia de sustentação mecanística. Caminhos ampliados recebem penalidade no escore e exigem revisão adicional."}
    </p>
  );
}
function PairHeading({
  a,
  c,
  intermediaries,
  intent,
}: {
  a: string;
  c: string;
  intermediaries: string[];
  intent: ResearchIntent;
}) {
  const en = useLanguage().language === "en";
  return (
    <>
      <p className="text-sm text-primary">{t(INTENT_LABELS[intent])}</p>
      <h2 className="mt-3 font-display text-xl font-semibold">
        {a} <span className="text-muted-foreground">⇢</span> {c}
      </h2>
      {intermediaries.length > 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          {en ? "Bridge concepts: " : "Conceitos-ponte: "}
          {intermediaries.join(", ")}
        </p>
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
  const [nli, setNli] = useState<Mode>(false);
  const [focus, setFocus] = useState(false);
  const [ratings, setRatings] = useState<Record<string, ReturnType<typeof evidenceRank>>>({});
  const record = (ids: string[], assessment: EvidenceAssessment) =>
    setRatings((old) => ({ ...old, [statusKey(ids)]: evidenceRank(assessment) }));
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
    queryKey: ["audited-candidates", start, anchor, frontierOffset, focus],
    queryFn: () => discoverOpenPaths({ data: { start, a: anchor, frontierOffset, focus } }),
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
        focus,
        preferredBridge: b && validId(b) ? b : undefined,
      },
    });
  };
  useEffect(() => {
    if (validId(initial.a) && validId(initial.c) && initial.a !== initial.c)
      run(initial.a, initial.c, initial.b);
  }, []);
  const bridge =
    result?.paths.find((p) => p.id === selected) ??
    (maxEdges > 2 ? result?.paths.find((p) => p.nodes.length > 3) : undefined) ??
    result?.paths[0];
  const statusKey = (ids: string[]) =>
    String(focus) + ":" + String(nli) + ":" + start + ":" + ids.join("|");
  const rank = (ids: string[]) => ratings[statusKey(ids)];
  const bridges = [...(result?.paths ?? [])].sort(
    (x, y) => compareEvidence(rank(x.id.split("|")), rank(y.id.split("|"))) || y.score - x.score,
  );
  const paths =
    open.data?.paths
      .filter(
        (p) =>
          (intent === "all" || intentsFor(p.ids[0]!, p.ids[2]!).includes(intent)) &&
          (evidenceFilter === "all" ||
            (ratings[statusKey(p.ids)]?.status ?? "pending") === evidenceFilter),
      )
      .sort(
        (x, y) =>
          compareEvidence(rank(x.ids), rank(y.ids)) ||
          (focus ? methodCount(x.ids) - methodCount(y.ids) : 0) ||
          y.score - x.score,
      ) ?? [];
  useEffect(() => {
    if (!c && !search.isPending && paths[0]) {
      const p = paths[0];
      run(p.ids[0]!, p.ids[2]!, p.ids[1]!, 2);
    }
  }, [open.data, start, c]);
  const currentCandidate = paths.find((p) => p.ids[0] === a && p.ids[2] === c);
  const { ai, apiKey } = useAgentSession();
  const needsCheck = (p: { ids: string[] }) => !rank(p.ids) || rank(p.ids)?.unavailable;
  const bridgeItems = bridges.map((p) => ({ ids: p.id.split("|") }));
  const verifyRecommendations = async (items: { ids: string[] }[] = paths) => {
    if (checking) return;
    setChecking(true);
    const end =
      start === 0 ? archiveCatalog.end : auditedPeriods.find((p) => p.start === start)?.end;
    try {
      if (end === undefined) return;
      for (const p of items.filter(needsCheck).slice(0, 5)) {
        try {
          const assessment = await checkEvidence({
            data: {
              a: label(p.ids[0]!),
              c: label(p.ids.at(-1)!),
              cutoffYear: end,
              plans: [],
              expanded: p.ids.length > 3,
              decadePlan: { start, revision: decadeManifest.revision, path: p.ids },
            },
          });
          record(p.ids, await screenNli(assessment, nli));
        } catch {
          continue;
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
            `Corte ${start === 0 ? archiveCatalog.end : auditedPeriods.find((p) => p.start === start)?.end}: cada agente vê apenas artigos reais do PubMed publicados até esse ano.`,
            "Agents use real PubMed papers within the selected period.",
          )}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          {tr(
            "Os agentes recuperam títulos e resumos no PubMed e consultam trechos do texto integral no PubMed Central quando disponíveis. O relatório sinaliza as fontes avaliadas apenas pelo resumo.",
            "Agents retrieve titles and abstracts from PubMed and consult passages from PubMed Central when available. The report identifies sources assessed by abstract only.",
          )}
        </p>
        <Select
          value={String(start)}
          onValueChange={(value) => {
            setStart(Number(value));
            setC("");
            search.reset();
            select("");
          }}
        >
          <SelectTrigger className="mt-3 h-9">
            <SelectValue aria-label={tr("Ano de corte", "Cutoff year")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="0">
              {tr("Visão global", "Global overview")} · {archiveCatalog.start}–{archiveCatalog.end}
            </SelectItem>
            {auditedPeriods.map((p) => (
              <SelectItem key={p.start} value={String(p.start)}>
                {tr("Até", "Through")} {p.end} · 1800–{p.end}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="mt-3 text-xs text-muted-foreground">
          {tr(
            "Corte cumulativo desde 1800. Verifique as recomendações para priorizar caminhos com resumos utilizáveis em cada ligação e PMIDs distintos. O percentil é relativo à lista filtrada.",
            "Cumulative from 1800. Check recommendations to prioritize paths with usable abstracts on each edge and distinct PMIDs. Percentiles refer to the filtered list.",
          )}
        </p>
        <label className="mt-3 block text-xs">
          <input
            type="checkbox"
            disabled={checking || search.isPending}
            checked={focus}
            onChange={(e) => {
              setFocus(e.target.checked);
              search.reset();
              setC("");
              select("");
            }}
          />{" "}
          {tr("Priorizar conexões biológicas", "Prioritize biological connections")}
        </label>
        <p className="text-[11px] text-muted-foreground">
          {tr(
            "Experimental · explora quatro pontes e reduz a prioridade de instrumentos e métodos MeSH. Pode perder conexões clínicas.",
            "Experimental · explores four bridges and downweights MeSH tools and methods. May miss clinical links.",
          )}
        </p>
        <label className="block mt-3 text-xs">
          Scientific NLI
          <select
            className="w-full bg-background p-2 border rounded"
            value={nli || "off"}
            disabled={checking}
            onChange={(e) =>
              setNli(
                e.target.value === "off"
                  ? false
                  : e.target.value === "science"
                    ? "science"
                    : "general",
              )
            }
          >
            <option value="off">{tr("Somente regras", "Rules only")}</option>
            <option value="general">DeBERTa · {tr("geral", "general")}</option>
            <option value="science">
              SciVerify · SciFact · {tr("não comercial", "non-commercial")}
            </option>
          </select>
        </label>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {tr(
            "Inferência local gratuita · ~110 MB por modelo. Refaça os lotes ao trocar. ",
            "Free local inference · ~110 MB per model. Recheck batches after switching. ",
          )}
          <a
            className="underline"
            target="_blank"
            rel="noreferrer"
            href="https://huggingface.co/hitenn577/sciverify-nli-scifact-onnx"
          >
            SciVerify · hitenn577
          </a>{" "}
          ·{" "}
          <a
            className="underline"
            target="_blank"
            rel="noreferrer"
            href="https://creativecommons.org/licenses/by-nc/2.0/"
          >
            CC BY-NC 2.0
          </a>
        </p>
        <Registry en={en} />
        <HistoryAudit en={en} />
        <RetroResults en={en} />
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
          {tr("Estado das evidências", "Evidence status")}
          <select
            value={evidenceFilter}
            onChange={(e) => setEvidenceFilter(e.target.value)}
            className="mt-1 w-full rounded border border-border bg-background p-2"
          >
            <option value="all">
              {tr("Todos · pendentes identificados", "All · pending identified")}
            </option>
            <option value="expanded">{tr("Exploração ampliada", "Expanded exploration")}</option>
            <option value="ready">{tr("Pronta para gerar", "Ready to generate")}</option>
            <option value="pending">{tr("Evidência pendente", "Evidence pending")}</option>
          </select>
        </label>
        <Button
          variant="outline"
          size="sm"
          className="mt-2 w-full"
          disabled={checking || !paths.some(needsCheck)}
          onClick={() => void verifyRecommendations()}
        >
          {checking
            ? tr("Verificando recomendações…", "Checking recommendations…")
            : tr("Verificar 5 recomendações", "Check 5 recommendations")}
        </Button>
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
                    <span>{placement(i, paths.length, en)}</span>
                  </div>
                  <p className="mt-1 leading-snug">
                    {p.ids.map(label).join(" → ")}
                    {methodCount(p.ids) > 0 && tr(" · Método ou instrumento", " · Method or tool")}
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {ratings[statusKey(p.ids)]?.status === "ready"
                      ? tr("Pronta para gerar", "Ready to generate")
                      : ratings[statusKey(p.ids)]?.status === "expanded"
                        ? tr("Exploração ampliada", "Expanded exploration")
                        : !rank(p.ids)
                          ? tr("Não verificada", "Unchecked")
                          : rank(p.ids)?.unavailable
                            ? tr("Busca incompleta", "Incomplete search")
                            : tr("Suporte insuficiente", "Insufficient support")}{" "}
                    · A–B {fmt(p.supports[0]!)} · B–C {fmt(p.supports[1]!)}
                    {rank(p.ids) &&
                      " · " +
                        tr("apoio direto ", "direct support ") +
                        rank(p.ids)!.support.join(" / ")}
                    {rank(p.ids)?.nliFailed && tr(" · NLI indisponível", " · NLI unavailable")}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4 lg:p-6">
        <div className="w-full space-y-5">
          {result && bridge ? (
            <AuditedReport
              nli={nli}
              focus={focus}
              key={JSON.stringify([
                result.periodKey,
                result.revision,
                bridge.id,
                language,
                currentIntent,
              ])}
              result={result}
              bridge={bridge}
              bridgeRank={placement(bridges.indexOf(bridge), bridges.length, en)}
              intent={currentIntent}
              expanding={search.isPending}
              onExpand={() => run(a, c, undefined, result.maxEdges === 2 ? 4 : 2)}
              onAssessment={(assessment) =>
                record(
                  bridge.nodes.map((n) => n.id),
                  assessment,
                )
              }
            />
          ) : (
            <>
              <section className="panel p-5">
                <PairHeading
                  a={c ? label(a) : tr("Selecione uma recomendação", "Select a recommendation")}
                  c={c ? label(c) : ""}
                  intermediaries={currentCandidate ? [label(currentCandidate.ids[1]!)] : []}
                  intent={c ? (intentsFor(a, c)[0] ?? "exploratory") : "exploratory"}
                />
                <section className="mt-4 space-y-3 rounded-lg border border-border p-4">
                  <h3 className="text-sm font-semibold" role="status">
                    {search.isPending
                      ? tr("Verificando evidências…", "Checking evidence…")
                      : tr("Evidência pendente", "Evidence pending")}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {search.isError
                      ? tr(
                          "Falha na consulta da rede. Tente novamente.",
                          "Graph query failed. Try again.",
                        )
                      : tr(
                          "A geração será liberada somente após a recuperação das referências.",
                          "Generation will be enabled only after retrieval of references.",
                        )}
                  </p>
                  <EvidenceThreshold />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!c || search.isPending}
                      onClick={() => run(a, c)}
                    >
                      {tr("Verificar novamente", "Check again")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!c || search.isPending}
                      onClick={() => run(a, c, undefined, 4)}
                    >
                      {tr(
                        "Explorar caminhos com 3 ou 4 ligações",
                        "Explore paths with 3 or 4 edges",
                      )}
                    </Button>
                  </div>
                </section>
                <AiSettingsPanel hypothesis configuration={config.data} />
                <Button className="mt-4" disabled>
                  <BrainCircuit className="size-4" />
                  {tr("Gerar hipótese", "Generate hypothesis")}
                </Button>
              </section>
              <InvestigationPanel
                a={c ? label(a) : ""}
                c={c ? label(c) : ""}
                cutoff={
                  start === 0
                    ? archiveCatalog.end
                    : (auditedPeriods.find((p) => p.start === start)?.end ?? archiveCatalog.end)
                }
                language={language}
                ai={ai}
                apiKey={apiKey || undefined}
                ready={false}
                plans={[]}
              />
            </>
          )}
          <details className="panel p-5">
            <summary className="cursor-pointer text-sm font-semibold">
              {tr("Opções de descoberta", "Discovery options")}
            </summary>
            <div className="mt-3">
              <DescriptorInput
                name={tr("Conceito de partida", "Starting concept")}
                initial={anchor}
                vocabulary={vocab.data?.descriptors}
                onPick={(id) => {
                  setAnchor(id);
                  setC("");
                  search.reset();
                }}
              />
            </div>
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
                      {bridges.map((p, i) => (
                        <option key={p.id} value={p.id}>
                          {placement(i, bridges.length, en)} ·{" "}
                          {p.nodes.map((n) => n.label).join(" → ")} ·{" "}
                          {p.supports.map(fmt).join(" / ")}
                          {" · "}
                          {rank(p.id.split("|"))
                            ? tr("apoio direto ", "direct support ") +
                              rank(p.id.split("|"))!.support.join(" / ")
                            : tr("Não verificado", "Unchecked")}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={checking || search.isPending || !bridgeItems.some(needsCheck)}
                    onClick={() => void verifyRecommendations(bridgeItems)}
                  >
                    {checking
                      ? tr("Verificando…", "Checking…")
                      : tr("Verificar até 5 caminhos", "Check up to 5 paths")}
                  </Button>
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
          </details>
        </div>
      </div>
    </div>
  );
}
