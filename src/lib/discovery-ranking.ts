import type { EvidenceAssessment } from "./evidence";
import { usableEvidence } from "./evidence-quality.ts";

export function periodsThrough<T extends { start: number; end: number; edges: number }>(
  periods: T[],
  key: number,
) {
  const end = key === 0 ? Infinity : periods.find((p) => p.start === key)?.end;
  if (end === undefined) throw new Error("Unknown cutoff");
  return periods.filter((p) => p.end <= end && p.edges > 0);
}

export function evidenceRank(assessment: EvidenceAssessment) {
  const sets = assessment.arms.map(
    (arm) => new Set(arm.articles.filter(usableEvidence).map((p) => p.pmid)),
  );
  const unique = new Set(sets.flatMap((s) => [...s]));
  const total = sets.reduce((sum, s) => sum + s.size, 0);
  const unavailable = assessment.arms.some((a) => a.failed);
  const ready = assessment.status !== "pending";
  return {
    status: assessment.status,
    tier: ready ? 2 : unavailable ? 1 : 0,
    quality: ready
      ? ((assessment.quality * unique.size) / Math.max(1, total)) * (unavailable ? 0.8 : 1)
      : 0,
    counts: sets.map((s) => s.size),
    unavailable,
  };
}

export function compareEvidence(
  a: ReturnType<typeof evidenceRank> | undefined,
  b: ReturnType<typeof evidenceRank> | undefined,
) {
  return (b?.tier ?? 1) - (a?.tier ?? 1) || (b?.quality ?? 0) - (a?.quality ?? 0);
}

export function placement(index: number, count: number, en: boolean) {
  if (index < 0) return "";
  const rank = "#" + (index + 1) + "/" + count;
  return count < 2
    ? rank
    : rank +
        (en ? " · percentile " : " · percentil ") +
        Math.round((100 * (count - 1 - index)) / (count - 1));
}
