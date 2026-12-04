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
  documented_evidence: z.string(),
  extrapolations: z.string(),
  context_compatibility: z.string(),
  contradictions: z.string(),
  references: z.array(z.string().regex(/^\d{1,10}$/)).min(1),
  title: z.string(),
  hypothesis: z.string(),
  mechanism: z.string(),
  bridge_reasoning: z.string(),
  testable_prediction: z.string(),
  experiment: z.string().min(1),
  potential_applications: z.string().min(1),
  next_steps: z.string().min(1),
  skeptic_critique: z.string(),
  confidence: z.number().min(0).max(1),
  novelty: z.enum(["alta", "media", "baixa"]),
  innovation_value: z.string(),
  falsification: z.string(),
  evidence_limitations: z.string(),
  research_plan: z.string().min(1).optional(),
});

export function normalizeHypothesis(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const out = { ...value } as Record<string, unknown>;
  if (Array.isArray(out["references"]))
    out["references"] = out["references"].map((v) =>
      typeof v === "number" && Number.isSafeInteger(v)
        ? String(v)
        : typeof v === "string"
          ? v.replace(/^PMID\s*:?\s*/i, "").trim()
          : v,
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
              excerpt: { type: "string", minLength: 10, maxLength: 220 },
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
