import { LaterLiterature } from "./LaterLiterature";
import { EvidenceSourceNote } from "./EvidenceSourceNote";
import { useState } from "react";
import { toast } from "sonner";
import type { VerificationResult } from "@/lib/hypothesis.functions";
import { downloadReportPdf } from "@/lib/report-pdf";
import { NeuricoPanel } from "./NeuricoPanel";
import { t, getLocale } from "@/lib/ui-language";
import { Localized, useLanguage } from "@/components/LanguageProvider";
import { Lightbulb, Link2, ShieldAlert, FlaskConical, Globe2, type LucideIcon } from "lucide-react";
import type { HypothesisResult } from "@/lib/hypothesis.functions";
import { CitationText } from "./CitationText";
import { Badge } from "./ui/badge";

export function HypothesisReport({
  result,
  onUpdate,
  check,
}: {
  result: HypothesisResult;
  check?: VerificationResult | undefined;
  onUpdate?: ((result: HypothesisResult) => void) | undefined;
}) {
  const [exporting, setExporting] = useState(false);
  const _uiLanguage = useLanguage().language;

  const articles = new Map(
    result.evidence_assessment.arms.flatMap((a) => a.articles).map((a) => [a.pmid, a]),
  );
  const ids = [...articles.keys()];
  const abstracts = [...articles.values()].filter((a) => a.abstract.trim().length >= 80).length;
  const path = result.evidence_assessment.arms
    .map((a) => a.from)
    .concat(result.evidence_assessment.arms.at(-1)?.to ?? result.pair[1]);
  const field = (title: string, body: string | undefined) => (
    <div className="mt-5">
      <h4 className="text-sm font-semibold">
        <Localized value={title} />
      </h4>
      <p className="mt-2 whitespace-pre-line text-sm leading-7 text-muted-foreground">
        <CitationText
          text={body || "Campo não disponível nesta resposta. Gere novamente para preenchê-lo."}
          pmids={ids}
        />
      </p>
    </div>
  );
  return (
    <article className="space-y-4" aria-label={t("Hipótese científica")}>
      <header className="panel p-5 sm:p-6">
        <button
          type="button"
          className="float-right rounded border px-3 py-1.5 text-sm hover:bg-secondary"
          disabled={exporting}
          onClick={async () => {
            setExporting(true);
            try {
              await downloadReportPdf(result, check);
            } catch {
              toast.error(
                _uiLanguage === "en"
                  ? "Unable to export PDF. Please try again."
                  : "Não foi possível exportar o PDF. Tente novamente.",
              );
            } finally {
              setExporting(false);
            }
          }}
        >
          {exporting
            ? _uiLanguage === "en"
              ? "Exporting…"
              : "Exportando…"
            : _uiLanguage === "en"
              ? "Export PDF"
              : "Exportar PDF"}
        </button>
        <p className="mb-3 text-xs font-medium uppercase tracking-widest text-muted-foreground">
          <Localized value={" Hipótese científica "} />
        </p>
        <h2 className="font-display text-xl font-semibold leading-snug sm:text-2xl">
          <Localized value={result.title} />
        </h2>
        <p
          className="mt-3 text-sm leading-relaxed text-muted-foreground"
          aria-label={t("Caminho da conexão")}
        >
          <Localized value={path.join(" → ")} />
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge variant="outline">
            <Localized
              value={
                result.decision === "reject"
                  ? "Proposta rejeitada pelo agente"
                  : result.evidence_assessment.status === "expanded"
                    ? "Exploração ampliada"
                    : "Exploratória · A–B–C"
              }
            />
          </Badge>
          {result.confidence !== undefined && (
            <>
              <Badge variant="outline">
                <Localized value={" Confiança estimada pelo agente: "} />
                <Localized value={(result.confidence * 100).toFixed(0)} />
                <Localized value={"% "} />
              </Badge>
              <Badge variant="outline">
                <Localized value={"Novidade estimada: "} />
                <Localized value={result.novelty} />
              </Badge>
            </>
          )}
          <Badge variant="secondary">
            <Localized
              value={result.ai ? `${result.ai.provider} · ${result.model}` : result.model}
            />
          </Badge>
        </div>
        {result.bibliometric ? (
          <p role="status" className="mt-3 text-sm leading-relaxed">
            {result.bibliometric === "fallback" &&
              (_uiLanguage === "en"
                ? "Free models could not complete a validated report. "
                : "Os modelos gratuitos não concluíram um relatório válido. ")}
            {_uiLanguage === "en"
              ? "This prediction uses bibliographic rules and PubMed abstracts. It tests co-indexing, without inferring a biological mechanism. Use the proposed comparison to evaluate it."
              : "Esta previsão usa regras bibliométricas e resumos do PubMed. Ela trata da coindexação de descritores, sem inferir um mecanismo biológico. Para avaliá-la, use a comparação proposta."}
          </p>
        ) : (
          <>
            <p className="mt-3 text-xs text-muted-foreground">
              <Localized value={articles.size} />{" "}
              <Localized
                value={articles.size === 1 ? "referência fornecida" : "referências fornecidas"}
              />
              <Localized value={" "} />
              <Localized value={"ao agente · "} />
              <Localized value={abstracts} />
              <Localized value={" com resumo utilizável · corte "} />
              <Localized value={result.cutoff_year} />
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
              <Localized
                value={
                  " A confiança não é uma probabilidade calibrada de acerto. A novidade estimada não comprova ineditismo na literatura. "
                }
              />
            </p>
          </>
        )}
        {!!result.failedAttempts?.length && (
          <details className="mt-3 text-xs text-muted-foreground">
            <summary className="cursor-pointer">
              {_uiLanguage === "en" ? "AI attempts" : "Tentativas de IA"}
            </summary>
            <ul>
              {result.failedAttempts.map((attempt, index) => (
                <li key={index}>
                  {attempt.provider} · {attempt.model} · {attempt.outcome} ·{" "}
                  {(attempt.elapsedMs / 1000).toFixed(1)} s
                </li>
              ))}
            </ul>
          </details>
        )}
      </header>
      <ReportSection title={t("Descoberta")} icon={Lightbulb}>
        <Localized value={field("Hipótese central", result.hypothesis)} />
        <Localized value={field("Mecanismo proposto", result.mechanism)} />
        <Localized value={field("Contribuição científica", result.innovation_value)} />
      </ReportSection>
      <ReportSection title={t("Fundamentação científica")} icon={Link2}>
        <Localized value={field("Evidências documentadas", result.documented_evidence)} />
        <Localized value={field("Construção da conexão científica", result.bridge_reasoning)} />
        <Localized value={field("Extrapolações e pressupostos", result.extrapolations)} />
        <EvidenceSourceNote sources={result.evidence_sources} />
        {result.readings?.map((r, i) => (
          <section className="mt-4 rounded-md border p-4 text-sm" key={i}>
            <h4 className="font-semibold">
              {_uiLanguage === "en" ? "Evidence for link" : "Evidência da ligação"} {r.arm} ·{" "}
              <a
                className="text-primary underline"
                href={`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`}
                target="_blank"
                rel="noreferrer"
              >
                PMID {r.pmid}
              </a>
            </h4>
            <blockquote className="my-2 border-l-2 pl-3 italic">{r.excerpt}</blockquote>
            <p>{r.observation}</p>
            <p className="mt-2 text-muted-foreground">{r.limitation}</p>
          </section>
        ))}
        <details className="mt-5 rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            <Localized value={" Referências por ligação ("} />
            <Localized value={articles.size} />
            <Localized value={") "} />
          </summary>
          <div className="mt-3 space-y-4">
            <Localized
              value={result.evidence_assessment.arms.map((arm, i) => (
                <div key={i}>
                  <p className="text-xs font-semibold">
                    <Localized value={arm.from} />
                    <Localized value={" → "} />
                    <Localized value={arm.to} />
                  </p>
                  {arm.queries?.length ? (
                    <details className="mt-2 text-xs text-muted-foreground">
                      <summary className="cursor-pointer">
                        {_uiLanguage === "en" ? "Search provenance" : "Proveniência da busca"}
                      </summary>
                      <ul className="mt-2 space-y-1 break-words">
                        {arm.queries.map((query, index) => (
                          <li key={index}>{query}</li>
                        ))}
                      </ul>
                      <p className="mt-2">{result.evidence_assessment.checkedAt}</p>
                    </details>
                  ) : null}
                  <ul className="mt-2 space-y-2">
                    <Localized
                      value={arm.articles.map((a) => (
                        <li key={a.pmid} className="text-xs leading-relaxed">
                          <a
                            href={`https://pubmed.ncbi.nlm.nih.gov/${a.pmid}/`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary underline underline-offset-2"
                          >
                            <Localized value={a.title || `PMID ${a.pmid}`} />
                          </a>
                          {a.publication_types?.length ? (
                            <p className="mt-1 text-muted-foreground">
                              {a.publication_types.join(" · ")}
                            </p>
                          ) : null}
                          <span className="text-muted-foreground">
                            <Localized value={" "} />
                            <Localized value={" · PMID "} />
                            <Localized value={a.pmid} />
                            <Localized value={" · "} />
                            <Localized value={a.year ?? "ano não informado"} />
                          </span>
                        </li>
                      ))}
                    />
                  </ul>
                </div>
              ))}
            />
          </div>
        </details>
      </ReportSection>
      <ReportSection title={t("Avaliação crítica")} icon={ShieldAlert} critical>
        <Localized value={field("Consistência das evidências", result.context_compatibility)} />
        <Localized
          value={field("Contradições e explicações alternativas", result.contradictions)}
        />
        <Localized value={field("Limitações", result.evidence_limitations)} />
        <Localized
          value={field(
            result.bibliometric
              ? _uiLanguage === "en"
                ? "Selection bias"
                : "Viés de seleção"
              : "Parecer do agente cético",
            result.skeptic_critique,
          )}
        />
      </ReportSection>
      <ReportSection title={t("Validação experimental")} icon={FlaskConical}>
        <Localized value={field("Previsões testáveis", result.testable_prediction)} />
        <Localized value={field("Experimento proposto", result.experiment)} />
        <Localized value={field("Critérios de refutação", result.falsification)} />
        <EvidenceSourceNote sources={check?.evidence_sources} />
      </ReportSection>
      <ReportSection title={t("Impacto e perspectivas")} icon={Globe2}>
        <Localized value={field("Aplicações potenciais", result.potential_applications)} />
        <Localized value={field("Próximos passos de investigação", result.next_steps)} />
      </ReportSection>
      {!!result.dialogue?.length && (
        <section className="panel space-y-3 p-5" aria-label={t("Conversa entre agentes")}>
          <h3 className="font-display text-lg font-semibold">
            {_uiLanguage === "en" ? "Agent conversation" : "Conversa entre agentes"}
          </h3>
          <p className="text-xs text-muted-foreground">
            {_uiLanguage === "en"
              ? "Public scientific messages generated in separate calls, with the model actually used."
              : "Mensagens científicas produzidas em chamadas separadas, com o modelo efetivamente utilizado."}
          </p>
          {result.dialogue_notice && (
            <p role="status" className="text-sm text-muted-foreground">
              {result.dialogue_notice}
            </p>
          )}
          {result.dialogue.map((message, i) => (
            <div key={i} className="rounded-lg border p-4">
              <h4 className="font-semibold">
                {message.role === "proposer"
                  ? _uiLanguage === "en"
                    ? "Formulating agent"
                    : "Agente formulador"
                  : _uiLanguage === "en"
                    ? "Critical review and synthesis"
                    : "Agente revisor e síntese"}
              </h4>
              <div className="mb-2 text-xs text-muted-foreground">
                {message.provider} · {message.model}
              </div>
              <p className="whitespace-pre-line text-sm leading-relaxed">
                <CitationText text={message.text} pmids={ids} />
              </p>
            </div>
          ))}
        </section>
      )}
      {check?.later && <LaterLiterature check={check} />}
      <NeuricoPanel result={result} onUpdate={onUpdate} />
    </article>
  );
}
function ReportSection({
  title,
  icon: Icon,
  critical = false,
  children,
}: {
  title: string;
  icon: LucideIcon;
  critical?: boolean;
  children: React.ReactNode;
}) {
  const _uiLanguage = useLanguage().language;

  return (
    <section className="panel p-5 sm:p-6" aria-label={t(title)}>
      <h3 className="flex items-center gap-2.5 font-display text-lg font-semibold">
        <Icon
          aria-hidden="true"
          strokeWidth={1.6}
          className={`size-5 shrink-0 ${critical ? "text-destructive" : "text-primary"}`}
        />
        <Localized value={title} />
      </h3>
      <Localized value={children} />
    </section>
  );
}
