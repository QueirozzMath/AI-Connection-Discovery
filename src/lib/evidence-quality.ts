import type { EvidenceArticle } from "./evidence";
export function isRetracted(article: Pick<EvidenceArticle, "publication_types">) {
  return (
    article.publication_types?.some((type) =>
      /^(retracted publication|retraction of publication|retraction notice|withdrawn publication)$/i.test(
        type.trim(),
      ),
    ) ?? false
  );
}
export function usableEvidence(article: EvidenceArticle) {
  return (
    article.year !== null &&
    article.year >= 1800 &&
    article.abstract.trim().length >= 80 &&
    !isRetracted(article)
  );
}
