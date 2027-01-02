import { z } from "zod";
export const AiSettingsSchema = z.object({
  mode: z.enum(["free", "personal", "custom"]).default("free"),
  provider: z.enum(["gemini", "openai", "anthropic", "openrouter"]).default("gemini"),
  model: z.string().trim().max(200).default(""),
  generation: z.enum(["auto", "direct", "dialogue", "bibliometric"]).optional(),
  freeModel: z.string().trim().max(250).optional(),
  reasoningEffort: z.enum(["none", "low", "medium", "high", "xhigh"]).optional(),
  baseUrl: z.string().trim().max(500).default(""),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;
export const defaultAiSettings: AiSettings = {
  mode: "free",
  generation: "auto",
  provider: "gemini",
  model: "",
  baseUrl: "",
};
export type AiAttempt = { provider: string; model: string; outcome: string; elapsedMs: number };
export type AiProvenance = {
  provider: string;
  model: string;
  mode: AiSettings["mode"];
  attempts: AiAttempt[];
};
