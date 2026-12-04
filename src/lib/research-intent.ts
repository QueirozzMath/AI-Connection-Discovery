import substances from "./mesh-therapeutic-2026.json" with { type: "json" };
const therapeutic = new Set(substances);
export const RESEARCH_INTENTS = [
  "repurposing",
  "disease",
  "mechanism",
  "method_transfer",
  "cross_field",
  "exploratory",
] as const;
export type ResearchIntent = (typeof RESEARCH_INTENTS)[number];
export const INTENT_LABELS: Record<ResearchIntent, string> = {
  repurposing: "Reposicionamento de fármaco",
  disease: "Investigação de doença",
  mechanism: "Mecanismo biológico",
  method_transfer: "Nova aplicação de técnica",
  cross_field: "Transferência entre áreas",
  exploratory: "Hipótese exploratória",
};
type Endpoint = { id: string; cat: string; tree: string; label: string };
export function researchIntents(a: Endpoint, c: Endpoint): ResearchIntent[] {
  const nodes = [a, c],
    cats = new Set(nodes.map((n) => n.cat));
  const disease = nodes.some((n) => n.cat === "C" || n.tree.startsWith("F03"));
  const drug = nodes.some(
    (n) => n.cat === "D" && (n.tree.startsWith("D27.505.954") || therapeutic.has(n.id)),
  );
  const intents: ResearchIntent[] = [];
  if (disease && drug) intents.push("repurposing");
  if (cats.has("E")) intents.push("method_transfer");
  if (disease) intents.push("disease");
  if (cats.has("A") || cats.has("G")) intents.push("mechanism");
  if (cats.size > 1) intents.push("cross_field");
  return [...intents, "exploratory"];
}
