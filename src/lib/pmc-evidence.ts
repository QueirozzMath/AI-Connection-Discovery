export type EvidenceSource = {
  pmid: string;
  source: "pmc" | "abstract";
  pmcid?: string;
  reason?: "unavailable" | "retrieval" | "budget";
};

export type PmcEvidence = {
  source: EvidenceSource;
  passages: string;
};

export function evidenceSourceLabel({ source, pmcid, reason }: EvidenceSource, english: boolean) {
  if (source === "pmc" && pmcid) {
    return (english ? "Selected full-text passages" : "Trechos do texto integral") + " · " + pmcid;
  }
  const limits = {
    budget: ["reading budget reached", "limite de leitura atingido"],
    retrieval: ["PMC retrieval failed", "falha na consulta ao PMC"],
    unavailable: ["no usable PMC passages", "sem trechos utilizáveis no PMC"],
  };
  const limitation = limits[reason ?? "unavailable"][english ? 0 : 1];
  return (english ? "Abstract only" : "Apenas resumo") + " · " + limitation;
}

export function evidenceContains(
  excerpt: string,
  abstract: string,
  pmc?: PmcEvidence,
  ignoreCase = false,
) {
  const clean = (s: string) => (ignoreCase ? s.toLowerCase() : s).replace(/\s+/g, " ").trim();
  const quote = clean(excerpt);
  return (
    quote.length > 0 &&
    (clean(abstract).includes(quote) ||
      (pmc?.source.source === "pmc" && clean(pmc.passages).includes(quote)))
  );
}

/** Give every evidence arm a chance before filling the reading budget. */
export function interleaveEvidence<T extends { pmid: string }>(arms: T[][]): T[] {
  const ordered = new Map<string, T>();
  const size = arms.reduce((max, arm) => Math.max(max, arm.length), 0);
  for (let i = 0; i < size; i++) {
    for (const arm of arms) {
      const article = arm[i];
      if (article && !ordered.has(article.pmid)) ordered.set(article.pmid, article);
    }
  }
  return [...ordered.values()];
}

export function describePmcEvidence(pmc?: PmcEvidence) {
  return pmc?.source.source === "pmc"
    ? `PMC ${pmc.source.pmcid} (selected passages):\n${pmc.passages}`
    : "Abstract-only evidence. Full-text passages were not supplied; state the limitation.";
}
