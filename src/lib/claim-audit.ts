export function reading(n: { label: string; score: number } | undefined) {
  if (!n || n.score < 0.9) return "uncertain";
  return n.label === "entailment"
    ? "support"
    : n.label === "contradiction"
      ? "opposite"
      : "uncertain";
}
type Finding = {
  kind: string;
  target?: string | undefined;
  pmid: string;
  direct?: boolean | undefined;
  original?: boolean | undefined;
  crossCheck?: string | undefined;
};
export function synthesis(findings: Finding[], target: string) {
  const relevant = findings.filter(
    (f) => f.target === target && f.direct && f.original && f.crossCheck !== "disputed",
  );
  const count = (kind: string) =>
    new Set(relevant.filter((f) => f.kind === kind).map((f) => f.pmid)).size;
  const support = count("support"),
    opposite = count("contradiction"),
    nulls = count("null");
  const state: "unknown" | "mixed" | "multiple" | "single" | "opposite" | "null" =
    support && (opposite || nulls)
      ? "mixed"
      : support > 1
        ? "multiple"
        : support
          ? "single"
          : opposite
            ? "opposite"
            : nulls
              ? "null"
              : "unknown";
  return { state, support, opposite, nulls };
}
