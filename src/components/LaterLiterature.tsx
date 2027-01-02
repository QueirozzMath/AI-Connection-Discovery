import { synthesis } from "../lib/claim-audit";
import type { VerificationResult } from "@/lib/hypothesis.functions";
import { useLanguage } from "./LanguageProvider";

export function LaterLiterature({ check }: { check: VerificationResult }) {
  const en = useLanguage().language === "en";
  const tr = (pt: string, english: string) => (en ? english : pt);
  const report = check.later;
  if (!report) return null;
  const messages = {
    no_window: tr(
      "Ainda não há janela posterior a esse corte. Selecione um período histórico para gerar e verificar outra hipótese.",
      "There is no later window for this cutoff yet. Select a historical period to generate and verify another hypothesis.",
    ),
    unavailable: tr(
      "A busca no PubMed não pôde ser concluída.",
      "The PubMed search could not be completed.",
    ),
    partial: tr(
      "Parte das consultas falhou. A cobertura é parcial.",
      "Some queries failed. Coverage is partial.",
    ),
    searched: tr(
      "Busca limitada a até dez resultados por consulta, com avaliação dos resumos disponíveis.",
      "Search limited to up to ten results per query, with assessment of available abstracts.",
    ),
    review_unavailable: tr(
      "Os artigos foram recuperados, mas o provedor não entregou uma avaliação com trechos verificáveis. Tente novamente ou troque de modelo.",
      "Papers were retrieved, but the provider did not return an assessment with verifiable passages. Retry or switch models.",
    ),
  };
  const targets = {
    hypothesis: tr("Hipótese", "Hypothesis"),
    mechanism: tr("Mecanismo", "Mechanism"),
    prediction: tr("Previsão", "Prediction"),
  };
  const states = {
    unknown: tr("Sem teste direto identificado", "No direct test identified"),
    mixed: tr("Evidências divergentes", "Mixed evidence"),
    multiple: tr("Apoio em vários artigos", "Support in multiple papers"),
    single: tr("Apoio em um artigo", "Support in one paper"),
    null: tr("Resultado nulo", "Null finding"),
    opposite: tr("Resultado oposto", "Opposite result"),
  };
  const groups = [
    ["null", tr("Resultados nulos", "Null results")],
    ["indirect", tr("Contexto e evidência indireta", "Context and indirect evidence")],
    [
      "precedent",
      tr("A ideia já foi proposta ou testada?", "Was the idea previously proposed or tested?"),
    ],
    ["support", tr("Estudos que apoiam a hipótese", "Studies supporting the hypothesis")],
    [
      "contradiction",
      tr("Estudos que contradizem a hipótese", "Studies contradicting the hypothesis"),
    ],
  ] as const;
  const papers = new Map(check.articles.map((p) => [p.pmid, p]));
  const assessed = report.status === "searched" || report.status === "partial";
  return (
    <section
      className="panel space-y-4 p-5"
      aria-label={tr("Verificação pós-corte", "Post-cutoff verification")}
    >
      <h2 className="font-display text-lg font-semibold">
        {tr("Verificação pós-corte", "Post-cutoff verification")}
      </h2>
      <p className="text-sm">
        {tr("Corte", "Cutoff")} {report.cutoff} · {tr("Busca até", "Searched through")}{" "}
        {report.through} · {check.n_articles} {tr("resumos recuperados", "abstracts retrieved")}
      </p>
      <p className="text-sm text-muted-foreground" role="status">
        {messages[report.status]}
      </p>
      {assessed && report.claims && (
        <div className="space-y-2 text-sm">
          {(Object.keys(targets) as (keyof typeof targets)[]).map((target) => {
            const result = synthesis(report.findings, target);
            return (
              <details className="rounded border p-2" key={target}>
                <summary className="cursor-pointer font-semibold">
                  {targets[target]} · {states[result.state]}
                </summary>
                <p>{report.claims![target]}</p>
                <p>
                  {tr(
                    "PMIDs com apoio / oposição / resultado nulo",
                    "PMIDs supporting / opposing / null",
                  )}{" "}
                  · {result.support} / {result.opposite} / {result.nulls}
                </p>
              </details>
            );
          })}
          <p>
            {tr(
              "Triagem de estudos originais. PMIDs distintos podem descrever o mesmo ensaio. Divergências entre modelos ficam fora da contagem. Apoio à previsão não comprova o mecanismo.",
              "Screening of primary studies. Multiple PMIDs may describe one trial. Model conflicts are excluded from counts. Prediction support does not establish mechanism.",
            )}
          </p>
        </div>
      )}
      {assessed &&
        groups.map(([kind, title]) => {
          const findings = report.findings
            .filter((f) => f.kind === kind)
            .sort(
              (a, b) =>
                (papers.get(a.pmid)?.year ?? Infinity) - (papers.get(b.pmid)?.year ?? Infinity),
            );
          return (
            <div key={kind} className="space-y-2 border-t pt-3">
              <h3 className="font-semibold">{title}</h3>
              {!findings.length && (
                <p className="text-sm text-muted-foreground">
                  {tr(
                    "Nenhum trecho identificado nessa categoria entre os resumos recuperados.",
                    "No passage identified in this category among the retrieved abstracts.",
                  )}
                </p>
              )}
              {findings.map((f) => (
                <article key={f.pmid + f.target} className="space-y-1 text-sm">
                  <a
                    className="text-primary underline"
                    target="_blank"
                    rel="noreferrer"
                    href={`https://pubmed.ncbi.nlm.nih.gov/${f.pmid}/`}
                  >
                    PMID {f.pmid} · {papers.get(f.pmid)?.year} · {papers.get(f.pmid)?.title}
                  </a>
                  <blockquote className="border-l-2 pl-3 italic">{f.excerpt}</blockquote>
                  <p>
                    {f.target && targets[f.target]} · {f.explanation}
                  </p>
                  {f.assertion && (
                    <p>
                      {tr("Afirmação avaliada", "Claim assessed")} · {f.assertion}
                    </p>
                  )}
                  {f.claim && <p className="text-xs text-muted-foreground">{f.claim}</p>}
                  {f.crossCheck && (
                    <strong>
                      NLI ·{" "}
                      {
                        {
                          agrees: tr("Concorda", "Agrees"),
                          disputed: tr("Divergência · revisar", "Conflict · review"),
                          uncertain: tr("Incerto", "Uncertain"),
                          unavailable: tr("Indisponível", "Unavailable"),
                        }[f.crossCheck]
                      }
                    </strong>
                  )}
                </article>
              ))}
            </div>
          );
        })}
      <div className="space-y-2 border-t pt-3">
        <h3 className="font-semibold">
          {tr("O que ficou sem resposta", "What remains unanswered")}
        </h3>
        {report.unanswered.length ? (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {report.unanswered.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {tr(
              "A busca não estabeleceu a cobertura da literatura nem a novidade da proposta.",
              "The search did not establish literature coverage or novelty.",
            )}
          </p>
        )}
      </div>
      {!!report.queries.length && (
        <details className="text-sm">
          <summary className="cursor-pointer">
            {tr("Consultas e registros recuperados", "Queries and retrieved records")}
          </summary>
          <ul className="mt-2 space-y-2 break-words">
            {report.queries.map((q) => (
              <li key={q.query}>
                {q.query} · {q.retrieved ?? tr("consulta falhou", "query failed")}
              </li>
            ))}
          </ul>
          <ul className="mt-2 space-y-1">
            {check.articles.map((p) => (
              <li key={p.pmid}>
                <a
                  className="text-primary underline"
                  href={`https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/`}
                  target="_blank"
                  rel="noreferrer"
                >
                  PMID {p.pmid} · {p.title}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
