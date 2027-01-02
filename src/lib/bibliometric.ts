import type { EvidenceAssessment, EvidenceArticle } from "./evidence";
import { usableEvidence } from "./evidence-quality.ts";

// Predict a bibliographic event, never infer a biological mechanism from co-indexing.
export function bibliometricDraft(
  assessment: EvidenceAssessment,
  cutoff: number,
  language: "pt" | "en",
) {
  const tr = (pt: string, en: string) => (language === "en" ? en : pt);
  const arms = assessment.arms.map((arm) => ({
    ...arm,
    articles: arm.articles.filter((p) => usableEvidence(p) && p.year! <= cutoff),
  }));
  if (
    assessment.status === "pending" ||
    arms.length < 2 ||
    arms.some((arm) => new Set(arm.articles.map((p) => p.pmid)).size < 2)
  )
    throw new Error(assessment.reason);
  const a = arms[0]!.from,
    c = arms.at(-1)!.to;
  const path = [a, ...arms.map((arm) => arm.to)];
  const bridges = path.slice(1, -1).join(" → ");
  const ids = arms.flatMap((arm) => arm.articles.map((p) => p.pmid));
  const references = [...new Set(ids)];
  const shared = references.filter((id) => ids.filter((x) => x === id).length > 1);
  const unique = (p: EvidenceArticle) => !shared.includes(p.pmid);
  const counts = arms.map((arm) => arm.articles.filter(unique).length);
  const weakest = arms[counts.indexOf(Math.min(...counts))]!;
  const weakPair = weakest.from + " → " + weakest.to;
  const readings = arms.map(({ from, to, articles }, i) => {
    const words = [
      ...new Set(
        (from + " " + to)
          .toLowerCase()
          .split(/[^\p{L}\d]+/u)
          .filter((w) => w.length >= 4),
      ),
    ];
    // Prefer a relevant, verbatim window from a paper exclusive to this arm.
    const choices = articles.flatMap((p) => {
      const tokens = p.abstract.slice(0, 5000).trim().split(/\s+/);
      return tokens.flatMap((_, start) => {
        const excerpt = tokens.slice(start, start + 16).join(" ");
        if (excerpt.length < 10 || excerpt.length > 220 || /\bPMID\b|https?:/i.test(excerpt))
          return [];
        const score = words.filter((w) => excerpt.toLowerCase().includes(w)).length;
        return [{ p, excerpt, score: 2 * score + Number(unique(p)) }];
      });
    });
    const best = choices.sort((x, y) => y.score - x.score)[0];
    if (!best) throw new Error(tr("Resumo sem trecho citável.", "No quotable abstract passage."));
    return {
      arm: i + 1,
      pmid: best.p.pmid,
      excerpt: best.excerpt,
      observation: tr(
        `Registro de ${best.p.year} recuperado para ${from} → ${to}.`,
        `Record from ${best.p.year} retrieved for ${from} → ${to}.`,
      ),
      limitation: tr(
        "O trecho identifica o contexto do resumo. A direção da relação exige leitura crítica.",
        "This passage gives abstract context. The direction of the relation requires critical reading.",
      ),
    };
  });
  const evidence = arms
    .map(
      ({ from, to, articles }, i) =>
        `${from} → ${to} · ${articles.length} ${tr("resumos", "abstracts")} (${counts[i]} ${tr("exclusivos desta ligação", "unique to this edge")}). ` +
        articles.map((p) => `PMID ${p.pmid} (${p.year})`).join(", "),
    )
    .join("\n");
  return {
    readings,
    references,
    decision: "propose",
    title: tr(
      `Hipótese bibliométrica sobre ${a} e ${c}`,
      `Bibliometric hypothesis about ${a} and ${c}`,
    ),
    documented_evidence: evidence,
    hypothesis: tr(
      `Em artigos posteriores a ${cutoff}, a coindexação de ${a} e ${c} será mais frequente em trabalhos indexados também por ${bridges} do que em trabalhos comparáveis sem esses descritores intermediários.`,
      `In papers after ${cutoff}, co-indexing of ${a} and ${c} will be more frequent in papers also indexed by ${bridges} than in comparable papers without those intermediaries.`,
    ),
    mechanism: tr(
      "Uma possível explicação é a convergência de temas de pesquisa. A indexação não permite deduzir um mecanismo biológico.",
      "Convergence of research topics could explain the pattern. Indexing cannot establish a biological mechanism.",
    ),
    bridge_reasoning: tr(
      `O caminho ${path.join(" → ")} reúne ${references.length} artigos distintos. ${shared.length} aparecem em mais de uma ligação.`,
      `The path ${path.join(" → ")} combines ${references.length} distinct papers. ${shared.length} appear on multiple edges.`,
    ),
    context_compatibility: tr(
      "Conferir se a ponte tem o mesmo significado nos dois extremos e comparar populações e tipos de estudo.",
      "Check whether the bridge has the same meaning at both ends and compare populations and study designs.",
    ),
    contradictions: tr(
      "Resultados discordantes não foram avaliados. Mudanças na indexação podem explicar o padrão.",
      "Conflicting results were not assessed. Changes in indexing may explain the pattern.",
    ),
    extrapolations: tr(
      `A continuidade do padrão após ${cutoff} é uma previsão em aberto.`,
      `Persistence of the pattern after ${cutoff} is an open prediction.`,
    ),
    testable_prediction: tr(
      `Entre artigos sobre ${a}, a proporção que também recebe o descritor ${c} será maior no grupo com todos os intermediários.`,
      `Among papers on ${a}, the proportion also indexed with ${c} will be higher in the group with all intermediaries.`,
    ),
    experiment: tr(
      `Separar artigos sobre ${a} no PubMed por presença de todos ou ausência de todos os intermediários. Parear por ano e tipo de publicação. Deduplicar por PMID e comparar as proporções.`,
      `Group PubMed papers about ${a} by presence of all or absence of all intermediate terms. Match by year and publication type. Deduplicate by PMID and compare proportions.`,
    ),
    falsification: tr(
      "Uma diferença nula ou negativa estimada com precisão contraria a previsão. Poucos registros tornam o teste inconclusivo.",
      "A precisely estimated zero or negative difference undermines the prediction. Sparse records make the test inconclusive.",
    ),
    skeptic_critique: tr(
      "A seleção de pontes com alta coocorrência pode favorecer temas populares. Repetir com pontes de frequência semelhante.",
      "Selecting bridges with high co-occurrence can favor popular topics. Repeat with frequency-matched bridges.",
    ),
    evidence_limitations: tr(
      `Menor número de artigos exclusivos no conjunto recuperado: ${weakPair} (${Math.min(...counts)}). Os resumos são uma seleção, sem estimativa da prevalência no PubMed.`,
      `Fewest exclusive papers in this sample: ${weakPair} (${Math.min(...counts)}). These selected abstracts do not estimate prevalence in PubMed.`,
    ),
    innovation_value: tr(
      "A questão é se a ponte acrescenta poder preditivo à frequência dos extremos. Ineditismo não avaliado.",
      "The question is whether the bridge predicts more than endpoint frequencies alone. Novelty was not assessed.",
    ),
    potential_applications: tr(
      "Se replicado, o sinal pode orientar a triagem de literatura para revisão humana.",
      "If replicated, the signal could guide literature screening for human review.",
    ),
    next_steps: tr(
      `Revisar primeiro os registros de ${weakPair} e definir uma janela posterior independente.`,
      `Review the records for ${weakPair} first and define an independent later time window.`,
    ),
    research_plan: tr(
      "Pré-registrar a janela, consultas MeSH exatas e critérios de exclusão. Estimar a diferença ajustada entre proporções e seu intervalo de confiança. Repetir excluindo revisões e publicar consultas, datas e PMIDs para reprodução.",
      "Preregister the interval, exact MeSH queries and exclusions. Estimate the adjusted difference in proportions and its confidence interval. Repeat excluding reviews and publish queries, dates and PMIDs for replication.",
    ),
  };
}
