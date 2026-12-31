import { z } from "zod";
export const ReadingSchema = z.object({
  arm: z.number().int().min(1).max(4),
  pmid: z.string().regex(/^\d{1,10}$/),
  excerpt: z.string().trim().min(10).max(220),
  observation: z.string().trim().min(1),
  limitation: z.string().trim().min(1),
});
export const HypothesisSchema = z.object({
  readings: z.array(ReadingSchema).max(8).optional(),
  decision: z.enum(["propose", "reject"]),
  documented_evidence: z.string().trim().min(1),
  extrapolations: z.string().trim().min(1),
  context_compatibility: z.string().trim().min(1),
  contradictions: z.string().trim().min(1),
  references: z.array(z.string().regex(/^\d{1,10}$/)).min(1),
  title: z.string().trim().min(1),
  hypothesis: z.string().trim().min(1),
  mechanism: z.string().trim().min(1),
  bridge_reasoning: z.string().trim().min(1),
  testable_prediction: z.string().trim().min(1),
  experiment: z.string().trim().min(1),
  potential_applications: z.string().trim().min(1),
  next_steps: z.string().trim().min(1),
  skeptic_critique: z.string().trim().min(1),
  confidence: z.number().min(0).max(1),
  novelty: z.enum(["alta", "media", "baixa"]),
  innovation_value: z.string().trim().min(1),
  falsification: z.string().trim().min(1),
  evidence_limitations: z.string().trim().min(1),
  research_plan: z.string().trim().min(1).optional(),
});

// Offer short, addressable passages. Only the server expands their identifiers,
// and the result still has to match the selected arm, PMID and original abstract.
export function abstractQuotes(pmid: string, abstract: string) {
  const text = abstract.slice(0, 5000).trim().replace(/\s+/g, " ");
  const sentences = text.split(/(?<=[.!?]) +/);
  const candidates = sentences
    .map((sentence) => sentence.split(" ").slice(0, 16).join(" "))
    .filter(
      (quote) =>
        quote.length >= 10 &&
        quote.length <= 220 &&
        quote.split(" ").length >= 5 &&
        !/\bPMID\b|https?:/i.test(quote),
    );
  return [...new Set(candidates.slice(-3))].map((quote, index) => ({
    id: `QUOTE_${pmid}_${index + 1}`,
    quote,
  }));
}

export function normalizeHypothesis(value: unknown, quotes?: ReadonlyMap<string, string>): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const out = { ...value } as Record<string, unknown>;
  const pmid = (v: unknown) =>
    typeof v === "number" && Number.isSafeInteger(v)
      ? String(v)
      : typeof v === "string"
        ? v.replace(/^PMID\s*:?\s*/i, "").trim()
        : v;
  if (Array.isArray(out["references"])) out["references"] = out["references"].map(pmid);
  if (Array.isArray(out["readings"]))
    out["readings"] = out["readings"].map((r) =>
      r && typeof r === "object"
        ? {
            ...r,
            pmid: pmid(r.pmid),
            excerpt:
              typeof r.excerpt === "string" && r.excerpt.startsWith("QUOTE_")
                ? (quotes?.get(pmid(r.pmid) + ":" + r.excerpt) ?? "")
                : r.excerpt,
          }
        : r,
    );
  if (typeof out["confidence"] === "string" && /^\d+(?:\.\d+)?%$/.test(out["confidence"]))
    out["confidence"] = Number(out["confidence"].slice(0, -1)) / 100;
  const novelty: Record<string, string> = {
    high: "alta",
    medium: "media",
    low: "baixa",
    média: "media",
  };
  if (typeof out["novelty"] === "string")
    out["novelty"] = novelty[out["novelty"].toLowerCase()] ?? out["novelty"];
  return out;
}
const properties = Object.fromEntries(
  Object.keys(HypothesisSchema.shape).map((key) => [
    key,
    key === "readings"
      ? {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["arm", "pmid", "excerpt", "observation", "limitation"],
            properties: {
              arm: { type: "integer", minimum: 1, maximum: 4 },
              pmid: { type: "string" },
              excerpt: {
                type: "string",
                description:
                  "Copy a QUOTE_ identifier for this exact PMID, or a verbatim passage of 5 to 16 words.",
                maxLength: 220,
              },
              observation: { type: "string" },
              limitation: { type: "string" },
            },
          },
        }
      : key === "references"
        ? { type: "array", items: { type: "string", pattern: "^\\d{1,10}$" }, minItems: 1 }
        : key === "confidence"
          ? { type: "number", minimum: 0, maximum: 1 }
          : key === "decision"
            ? { type: "string", enum: ["propose", "reject"] }
            : key === "novelty"
              ? { type: "string", enum: ["alta", "media", "baixa"] }
              : { type: "string", minLength: 1 },
  ]),
);
export const hypothesisJsonSchema = {
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
};
