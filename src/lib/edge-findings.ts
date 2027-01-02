import type { EvidenceArm, EvidenceArticle } from "./evidence";
import { usableEvidence } from "./evidence-quality.ts";

// Modest ordering priors for triage, not probabilities or GRADE ratings.
const designs: [RegExp, string, string, number][] = [
  [
    /editorial|comment$|letter$|protocol/i,
    "Comentário, carta ou protocolo",
    "Comment, letter or protocol",
    0,
  ],
  [/meta-analysis/i, "Meta-análise", "Meta-analysis", 1.4],
  [/systematic review/i, "Revisão sistemática", "Systematic review", 1.3],
  [/randomized controlled trial/i, "Ensaio randomizado", "Randomized trial", 1.3],
  [/clinical trial|controlled clinical/i, "Ensaio clínico", "Clinical trial", 1.15],
  [/observational study/i, "Observacional", "Observational", 1],
  [/review/i, "Revisão narrativa", "Narrative review", 0.65],
  [/case reports/i, "Relato de caso", "Case report", 0.5],
];
function design(p: EvidenceArticle) {
  const types = p.publication_types ?? [];
  const found = designs.find(([re]) => types.some((t) => re.test(t)));
  if (found) return { name: [found[1], found[2]], weight: found[3] };
  const mesh = p.mesh?.map((m) => m.label) ?? [];
  if (mesh.some((t) => /^(cohort studies|case-control studies|cross-sectional studies)$/i.test(t)))
    return { name: ["Observacional (MeSH)", "Observational (MeSH)"], weight: 1 };
  if (mesh.includes("Animals") && !mesh.includes("Humans"))
    return { name: ["Modelo animal", "Animal model"], weight: 0.8 };
  return { name: ["Desenho indeterminado", "Unclear design"], weight: 0.75 };
}
export const labels = {
  support: ["Apoio à associação", "Association supported"],
  null: ["Resultado nulo", "Null finding"],
  against: ["Refutação explícita", "Explicit rebuttal"],
  mixed: ["Resultados mistos", "Mixed findings"],
  mention: ["Menção sem conclusão", "Mention only"],
  unclear: ["Relação não identificada", "Relationship unclear"],
  excluded: ["Fora do ranking", "Excluded"],
};
type Verdict = keyof typeof labels;
export function term(label: string) {
  const parts = label.split(", ").reverse().join(" ");
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[ -]+/g, "[ -]+");
  return "(?<![\\p{L}\\d])(?:" + [label, parts].map(escape).join("|") + ")(?![\\p{L}\\d])";
}
function judge(p: EvidenceArticle, pair: RegExp) {
  const excerpts: Partial<Record<Verdict, string>> = {};
  if (!usableEvidence(p)) return { verdict: "excluded" as Verdict, excerpts };
  for (const sentence of p.abstract.split(/(?<=[.!?])\s+|\n+/)) {
    const match = pair.exec(sentence);
    if (!match) continue;
    excerpts.mention ??= sentence;
    const before = sentence.slice(0, match.index);
    const between = (match[1] ?? match[2] ?? "").trim();
    const after = sentence.slice(match.index + match[0].length);
    if (
      /\b(may|might|could|would|whether|determine|investigate|examine|evaluate|assess|proposed that|hypothes\w*|aim\w*|objective|background|methods|potential|suggest\w*|unclear|possibly|if|previously|but|however|although|whereas)\b|[?;]/i.test(
        sentence,
      ) ||
      /\b(not|no|neither|without|failed to|insufficient|lack of)\b/i.test(
        before.replace(/no (significant )?(association|correlation|relationship) between $/i, ""),
      )
    )
      continue;
    const linked = /^(and|with|on)$/i.test(between);
    if (
      linked &&
      /(?:refuted|disproved|ruled out) (?:the |a |an )?(?:proposed )?(?:association|link|relationship) between $/i.test(
        before,
      )
    )
      excerpts.against ??= sentence;
    else if (
      /^(?:(?:was|were|is|are) not (?:significantly )?(?:associated|correlated|linked) with|did not (?:significantly )?(?:affect|alter)|had no (?:significant )?effect on)$/i.test(
        between,
      ) ||
      (linked &&
        (/no (significant )?(association|correlation|relationship) between $/i.test(before) ||
          /^ (?:was|were) (?:not significant|not correlated|unrelated)\b/i.test(after)))
    )
      excerpts.null ??= sentence;
    else if (
      /\bp\s*>|\b(not|no|never|insignificant|nonsignificant|non-significant)\b/i.test(sentence)
    )
      continue;
    else if (
      /^(?:(?:(?:was|were|is|are) )?(?:(?:strongly|significantly|positively|negatively|inversely|directly|independently) ){0,2}(?:associated with|correlated with|linked to|predicts?|predicted|increases?|increased|decreased|reduced|reduces|inhibited|induced|promoted|affected)(?: the (?:risk|incidence|prevalence|levels?) of)?)$/i.test(
        between,
      ) ||
      (linked &&
        /(?:found|observed|showed|demonstrated|identified) (?:a |an )?(?:(?:significant|positive|negative|inverse|strong) ){0,2}(?:association|correlation|relationship) between $/i.test(
          before,
        ))
    )
      excerpts.support ??= sentence;
  }
  const verdict: Verdict =
    excerpts.support && (excerpts.null || excerpts.against)
      ? "mixed"
      : excerpts.against
        ? "against"
        : excerpts.null
          ? "null"
          : excerpts.support
            ? "support"
            : excerpts.mention
              ? "mention"
              : "unclear";
  if (verdict !== "mention") delete excerpts.mention;
  return { verdict, excerpts };
}
export function edgeFindings(arm: EvidenceArm, weighted = true) {
  const a = term(arm.from),
    b = term(arm.to);
  const pair = new RegExp("(?:" + a + "(.{0,100}?)" + b + "|" + b + "(.{0,100}?)" + a + ")", "iu");
  const rows = [...new Map(arm.articles.map((p) => [p.pmid, p])).values()].map((p) => {
    const result = judge(p, pair);
    const d = design(p);
    if (!weighted && d.weight) d.weight = 1;
    const n = p.nli;
    if (
      n &&
      result.verdict !== "excluded" &&
      result.verdict !== "null" &&
      result.verdict !== "mixed"
    ) {
      const confident =
        n.score >= 0.9 &&
        !/\b(may|might|could|whether|hypothes\w*|aims?|objectives?|methods|background|investigate|unclear|suggest\w*)\b|[?]/i.test(
          n.premise,
        );
      const prediction =
        confident && n.label === "entailment" && !/\b(no|not|without|neither)\b/i.test(n.premise)
          ? "support"
          : confident && n.label === "contradiction"
            ? "against"
            : undefined;
      if (prediction) {
        result.verdict =
          (result.verdict === "support" || result.verdict === "against") &&
          result.verdict !== prediction
            ? "mixed"
            : prediction;
        result.excerpts = { [result.verdict]: n.premise };
      } else if (result.verdict === "support" || result.verdict === "against") {
        result.verdict = "mention";
        result.excerpts = { mention: n.premise };
      }
    }
    return { pmid: p.pmid, ...d, ...result };
  });
  let support = 0,
    opposition = 0,
    count = 0;
  for (const row of rows) {
    if (row.verdict === "support" && row.weight) {
      support += row.weight;
      count++;
    }
    if (row.verdict === "against") opposition += row.weight;
    if (row.verdict === "null" || row.verdict === "mixed") opposition += row.weight * 0.35;
  }
  return { rows, count, strength: Math.min(5, support) / (1 + opposition), opposition };
}
