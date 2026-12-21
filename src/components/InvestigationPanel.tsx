import { EvidenceSourceNote } from "./EvidenceSourceNote";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "./ui/button";
import { runInvestigation } from "../lib/investigation/investigation.functions";
import { MODES, type Mode, type Plan, type Result } from "../lib/investigation/core";
import type { EnginePlanRef } from "../lib/investigation/engine-types";
import type { DecadePathRef } from "../lib/investigation/decade-discovery.server";
import type { AiSettings } from "../lib/ai-settings";

type Props = {
  a: string;
  c: string;
  cutoff: number;
  plans: Plan[];
  language: "pt" | "en";
  ai: AiSettings;
  apiKey: string | undefined;
  ready: boolean;
  live?: boolean;
  enginePlan?: EnginePlanRef | undefined;
  decadePlan?: DecadePathRef | undefined;
};
const storageKey = "acd-experimental-investigation-v1";
function readResult(key: string): Result | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(storageKey + ":" + key) ?? "null");
    return d?.key === key &&
      d.result?.version === 1 &&
      Array.isArray(d.result?.receipts) &&
      Array.isArray(d.result?.candidates)
      ? d.result
      : null;
  } catch {
    return null;
  }
}
export function InvestigationPanel(p: Props) {
  const tr = (pt: string, en: string) => (p.language === "en" ? en : pt);
  const key = JSON.stringify([
    p.a,
    p.c,
    p.cutoff,
    p.language,
    ...(p.live ? ["ncbi", p.plans] : []),
    ...(p.enginePlan ? [p.enginePlan] : []),
    ...(p.decadePlan ? [p.decadePlan] : []),
  ]);
  const [result, setResult] = useState<Result | null>(() => readResult(key));
  const [mode, setMode] = useState<Mode>(
    result?.mode ?? (p.live && !p.plans.length ? "text-adaptive" : "graph-adaptive"),
  );
  const [copied,setCopied]=useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const run = useServerFn(runInvestigation);
  const start = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await run({
        data: {
          a: p.a,
          c: p.c,
          cutoff: p.cutoff,
          ...(p.live ? { live: true } : {}),
          plans: p.enginePlan ? [] : p.plans,
          ...(p.enginePlan ? { enginePlan: p.enginePlan } : {}),
          ...(p.decadePlan ? { decadePlan: p.decadePlan } : {}),
          language: p.language,
          mode,
          ai: p.ai,
          apiKey: p.ai.mode === "free" ? undefined : p.apiKey,
        },
      });
      setResult(data);
      try {
        const itemKey = storageKey + ":" + key;
        const entries = JSON.parse(
          sessionStorage.getItem(storageKey + ":index") ?? "[]",
        ) as string[];
        const next = [itemKey, ...entries.filter((k) => k !== itemKey)].slice(0, 5);
        for (const item of entries)
          if (!next.includes(item) && item.startsWith(storageKey + ":"))
            sessionStorage.removeItem(item);
        sessionStorage.setItem(itemKey, JSON.stringify({ key, result: data }));
        sessionStorage.setItem(storageKey + ":index", JSON.stringify(next));
      } catch {
        /* Export remains available even if storage is full. */
      }
    } catch {
      setError(
        tr(
          "A investigação não foi concluída. Verifique a conexão, o índice do ano de corte e o provedor; o último resultado foi preservado.",
          "The investigation did not finish. Check the connection, cutoff index and provider; the last result was preserved.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  const download = () => {
    if (!result) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "acd-investigation.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const title: Record<Mode, string> = {
    "text-static": tr("Texto · busca fixa", "Text · fixed search"),
    "text-adaptive": tr("Texto · busca adaptativa", "Text · adaptive search"),
    "graph-static": tr("Grafo · busca fixa", "Graph · fixed search"),
    "graph-adaptive": tr("Grafo · busca adaptativa", "Graph · adaptive search"),
  };
  return (
    <section className="panel space-y-4 p-5">
      <h3 className="font-display text-lg font-semibold">
        {tr("Investigação experimental · P0", "Experimental investigation · P0")}
      </h3>
      <p className="text-sm text-muted-foreground">
        {tr(
          "Compara explicações concorrentes com as evidências do recorte. Até 6 consultas de literatura e 5 etapas de IA por execução (tentativas do provedor podem variar).",
          "Compares competing explanations using evidence from the selected period. Up to 6 literature queries and 5 AI stages per run (provider attempts may vary).",
        )}
      </p>
      {p.decadePlan && <p className="text-xs text-muted-foreground">
        {tr("Evidências do período", "Evidence from the period")} · {p.decadePlan.start || 1800}–{p.cutoff}
      </p>}
      {p.enginePlan && (
        <p className="text-xs text-muted-foreground">
          {tr("Corpus conectado · revisão", "Connected corpus · revision")}{" "}
          {p.enginePlan.revision.slice(0, 12)} · {p.enginePlan.retrieval} ·{" "}
          {p.enginePlan.scope === "text"
            ? tr("somente texto", "text only")
            : tr("texto + MeSH", "text + MeSH")}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {tr("Condição experimental", "Experimental condition")}
          <select
            className="rounded-md border border-border bg-background p-2"
            value={mode}
            disabled={busy}
            onChange={(e) => setMode(e.target.value as Mode)}
          >
            {MODES.filter((m) => !p.live || p.plans.length || m.startsWith("text")).map((m) => (
              <option key={m} value={m}>
                {title[m]}
              </option>
            ))}
          </select>
        </label>
        <Button
          onClick={() => void start()}
          disabled={
            busy || !p.ready || !p.a || !p.c || (mode.startsWith("graph") && !p.plans.length && !p.decadePlan)
          }
        >
          {busy
            ? tr("Investigando…", "Investigating…")
            : tr("Iniciar investigação", "Start investigation")}
        </Button>
        {result && (
          <Button variant="outline" onClick={download}>
            {tr("Exportar evidências e log", "Export evidence and log")}
          </Button>
        )}
      </div>
      <details className="rounded border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">{tr("Usar minha assinatura ChatGPT (manual)","Use my ChatGPT subscription (manual)")}</summary>
        <p className="mt-2 text-xs text-muted-foreground">{tr("Copie a tarefa e abra o ChatGPT. Selecione o modelo e o esforço na própria conta. O resultado externo não é validado nem importado automaticamente.","Copy the task and open ChatGPT. Select model and effort in your account. The external result is not automatically validated or imported.")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={async()=>{
            const prompt=tr("Investigue uma hipótese científica para","Investigate a scientific hypothesis for")+" "+p.a+" ↔ "+p.c+" · "+(p.decadePlan?.start||1800)+"–"+p.cutoff+". "+tr("Use apenas literatura publicada no intervalo; verifique PMIDs e resumos. Exija dois PMIDs distintos em cada braço de uma ponte A–B–C; diferencie observação, extrapolação e especulação. Proponha mecanismo concorrente, hipótese nula, experiência com controles e falsificador. Declare evidência insuficiente quando necessário e nunca invente citações.","Use only literature published within this period; verify PMIDs and abstracts. Require two distinct PMIDs per arm of an A–B–C bridge; separate observations, extrapolations and speculation. Propose competing mechanisms, a null explanation, controlled experiment and falsifier. Declare insufficient evidence when appropriate and never invent citations.")+(p.decadePlan?" MeSH: "+p.decadePlan.path.join(" → "):"")+(result?"\n\n"+JSON.stringify({papers:result.papers,receipts:result.receipts},null,2):"");
            try{await navigator.clipboard.writeText(prompt);setCopied(true)}catch{setCopied(false)}
          }}>{copied?tr("Tarefa copiada","Task copied"):tr("Copiar tarefa científica","Copy research task")}</Button>
          <a href="https://chatgpt.com/" target="_blank" rel="noreferrer" className="inline-flex items-center rounded-md border border-border px-3 py-1 text-xs font-medium text-primary">{tr("Abrir ChatGPT","Open ChatGPT")}</a>
        </div>
      </details>
      {mode.startsWith("graph") && !p.plans.length && !p.decadePlan && (
        <p className="text-sm text-muted-foreground">
          {tr(
            "Não há caminho local elegível. Escolha a condição textual ou outro par.",
            "No eligible local path. Choose a text condition or another pair.",
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {busy && (
        <p role="status" className="text-sm">
          {tr(
            "Consultando literatura e revisando hipóteses. O processo pode levar alguns minutos.",
            "Retrieving literature and reviewing hypotheses. This may take a few minutes.",
          )}
        </p>
      )}
      {result && (
        <div className="space-y-3">
          <p className="text-sm font-medium">
            {title[result.mode]} · {result.pair.join(" ↔ ")} · {result.cutoff}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              [result.papers.length, tr("Artigos", "Papers")],
              [result.receipts.length, tr("Consultas", "Queries")],
              [result.graph?.claims.length ?? 0, tr("Relações extraídas", "Extracted relations")],
              [result.candidates.length, tr("Propostas", "Proposals")],
            ].map(([n, label]) => (
              <div key={label} className="rounded border p-2">
                <div className="text-lg font-semibold">{n}</div>
                <div className="text-xs text-muted-foreground">{label}</div>
              </div>
            ))}
          </div>
          {result.trace.length < result.budget.maxModelCalls && (
            <div role="status" className="rounded-md border border-primary/40 bg-primary/5 p-3 text-sm">
              <p className="font-semibold">{tr("Investigação parcial · etapas de IA indisponíveis", "Partial investigation · AI stages unavailable")}</p>
              <p className="mt-1 text-xs text-muted-foreground">{result.trace.length}/{result.budget.maxModelCalls} {tr("etapas com resposta validada. Os artigos recuperados e o log foram preservados; isso não indica ausência de uma relação científica.", "stages with a validated response. Retrieved articles and the log were preserved; this does not indicate absence of a scientific relationship.")}</p>
            </div>
          )}
          <EvidenceSourceNote sources={result.evidenceSources} />
          {result.candidates.map((c) => {
            const review = result.reviews.find((r) => r.candidate === c.id);
            return (
              <article key={c.id} className="space-y-2 rounded-md border p-4">
                <div className="text-xs text-muted-foreground">
                  {c.id} · {c.mechanism} ·{" "}
                  {review?.verdict === "exploratory"
                    ? tr("Exploratória", "Exploratory")
                    : review?.verdict === "revise"
                      ? tr("Revisar", "Revise")
                      : tr("Insuficiente", "Insufficient")}
                </div>
                <h4 className="font-semibold">{c.title}</h4>
                <p className="text-sm">{c.hypothesis}</p>
                {[
                  [tr("Explicação concorrente", "Competing explanation"), c.alternative],
                  [tr("Previsão", "Prediction"), c.prediction],
                  [tr("Comparador", "Comparator"), c.comparator],
                  [tr("Desfecho mensurável", "Measurable outcome"), c.outcome],
                  [tr("Falsificador", "Falsifier"), c.falsifier],
                  [
                    tr("Crítica em chamada separada (LLM)", "Separate LLM critique"),
                    review?.critique,
                  ],
                  [tr("Próximo teste proposto", "Proposed next test"), review?.nextTest],
                ].map(([label, value]) => (
                  <div key={label} className="text-sm">
                    <strong>{label}:</strong> {value}
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  {result.notes
                    .filter((n) => c.notes.includes(n.id))
                    .map((n) => (
                      <a
                        key={n.id}
                        className="text-primary underline text-xs"
                        href={"https://pubmed.ncbi.nlm.nih.gov/" + n.pmid + "/"}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {n.id} · PMID {n.pmid}
                      </a>
                    ))}
                </div>
              </article>
            );
          })}
          {!!result.dialogue?.length && (
            <details className="rounded border p-3 text-sm" open>
              <summary className="cursor-pointer font-medium">{tr("Conversa entre agentes", "Agent conversation")}</summary>
              <p className="my-2 text-xs text-muted-foreground">{tr("Mensagens científicas validadas de cada etapa; não são experimentos executados.", "Validated scientific messages from each stage; not executed experiments.")}</p>
              {result.dialogue.map((m, i) => <div key={i} className="mt-3 rounded border p-3">
                <div className="font-medium">{m.stage === "generate" ? tr("Formulação", "Formulation") : m.stage === "falsify" ? tr("Revisão crítica", "Critical review") : tr("Análise de evidências", "Evidence analysis")}</div>
                <div className="mb-2 text-xs text-muted-foreground">{m.provider} · {m.model}</div>
                <p className="whitespace-pre-line">{m.text}</p>
              </div>)}
            </details>
          )}
          <details className="rounded border p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              {tr("Grafo de afirmações, lacunas e evidências", "Claim graph, gaps and evidence")}
            </summary>
            <p className="my-2 text-xs text-muted-foreground">
              {tr(
                "As relações são interpretações extraídas, não fatos validados. Contextos desconhecidos não implicam compatibilidade.",
                "Relations are extracted interpretations, not validated facts. Unknown contexts do not imply compatibility.",
              )}
            </p>
            {result.mechanisms.map((m) => (
              <div className="border-b py-2" key={m.id}>
                {m.id}: {m.paths.map((path) => path.join(" → ")).join(" + ")} ·{" "}
                {tr("Piso bibliográfico", "Bibliographic floor")}:{" "}
                {m.bibliographicFloor ? "✓" : "—"} · {tr("Lacunas", "Gaps")}:{" "}
                {m.gaps.join(", ") || "—"}
              </div>
            ))}
            {result.graph?.claims.map((c) => (
              <div key={c.id} className="border-b py-2">
                <strong>
                  {c.id} · {c.arm}
                </strong>{" "}
                {result.graph?.nodes.find((n) => n.id === c.from)?.label} → {c.relation} →{" "}
                {result.graph?.nodes.find((n) => n.id === c.to)?.label} · {c.stance} · {c.note}
                <div className="text-xs text-muted-foreground">
                  {[c.species, c.tissue, c.condition].join(" · ")}
                </div>
              </div>
            ))}
            {result.tensions?.map((v, i) => (
              <p key={i} className="border-b py-2 text-xs text-muted-foreground">
                {tr("Tensão potencial", "Potential tension")} {v.left} / {v.right} · {v.context}
              </p>
            ))}
            {result.notes.map((n) => (
              <div key={n.id} className="border-b py-2">
                <a
                  className="text-primary underline"
                  href={"https://pubmed.ncbi.nlm.nih.gov/" + n.pmid + "/"}
                  target="_blank"
                  rel="noreferrer"
                >
                  {n.id} · PMID {n.pmid}
                </a>
                <p className="italic">“{n.excerpt}”</p>
                <p>{n.observation}</p>
              </div>
            ))}
          </details>
          <details className="rounded border p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              {tr("Consultas, decisões e modelos", "Queries, decisions and models")}
            </summary>
            {result.receipts.map((r, i) => (
              <div key={i} className="border-b py-2">
                <p>
                  {r.query.kind} · {r.query.terms.join(" / ")} · {r.status} · {r.pmids.length} PMID
                </p>
                <p className="break-words text-xs text-muted-foreground">{r.request}</p>
              </div>
            ))}
            {result.planning.map((s, i) => (
              <p className="my-1 text-xs" key={i}>
                {s.query.terms.join(" / ")} · {s.score?.toFixed(3) ?? "—"} · {s.reason}
              </p>
            ))}
            {result.trace.map((s, i) => (
              <p className="my-1 text-xs" key={i}>
                {s.stage} · {s.provider}/{s.model} · {s.attempts} {tr("tentativas", "attempts")}
              </p>
            ))}
          </details>
          {result.warnings.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-muted-foreground">
              {result.warnings.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
