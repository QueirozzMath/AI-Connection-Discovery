import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AiSettingsSchema } from "../ai-settings";
import { MODES, investigate, type Result, type Query, type Paper } from "./core.ts";
import type { ValidatedPlan } from "./engine-types";

const Term = z.object({
  id: z.string().min(1).max(24),
  label: z.string().trim().min(1).max(200),
  aliases: z.array(z.string().max(200)).max(3),
});
const Plan = z
  .object({
    nodes: z.array(Term).min(3).max(5),
    arms: z
      .array(z.array(z.string().regex(/^\d{1,10}$/)).max(8))
      .min(2)
      .max(4),
  })
  .refine(
    (p) =>
      p.arms.length === p.nodes.length - 1 &&
      new Set(p.nodes.map((n) => n.id)).size === p.nodes.length,
  );
const EnginePlan = z.object({
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  path: z
    .array(z.string().regex(/^D\d{6,9}$/))
    .min(3)
    .max(5)
    .refine((p) => new Set(p).size === p.length),
  novelOnly: z.boolean(),
  retrieval: z.enum(["lexical", "hybrid", "scan"]),
  scope: z.enum(["text", "mesh"]),
});
const Descriptor = z.string().regex(/^D\d{6,9}$/);
const DecadePlan = z.object({
  start: z.union([z.literal(0), z.number().int().min(1800).max(2100)]),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  path: z.tuple([Descriptor, Descriptor, Descriptor]).refine((path) => new Set(path).size === 3),
});
const Input = z
  .object({
    a: z.string().trim().min(1).max(200),
    c: z.string().trim().min(1).max(200),
    cutoff: z.number().int().min(1800).max(2100),
    plans: z.array(Plan).max(3),
    live: z.boolean().optional(),
    enginePlan: EnginePlan.optional(),
    decadePlan: DecadePlan.optional(),
    language: z.enum(["pt", "en"]),
    mode: z.enum(MODES),
    ai: AiSettingsSchema.optional(),
    apiKey: z.string().trim().min(1).max(4096).optional(),
  })
  .refine(
    (x) =>
      [x.live, x.enginePlan, x.decadePlan].filter(Boolean).length <= 1 &&
      x.a !== x.c &&
      (x.enginePlan || x.decadePlan ||
        !x.mode.startsWith("graph") ||
        (x.plans.length > 0 &&
          x.plans.every((p) => p.nodes[0]?.label === x.a && p.nodes.at(-1)?.label === x.c))),
  );

const safe = (s: string) =>
  s
    .replace(/[^\p{L}\p{N}\s.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
export function pubmedQuery(q: Query, cutoff: number, start = 1800): string {
  const terms = q.terms.map(safe).filter(Boolean);
  if (!terms.length) throw new Error("Empty search");
  const fields = terms.map((t) =>
    q.kind === "pair" ? `("${t}"[MeSH Terms] OR "${t}"[Title/Abstract])` : `"${t}"[Title/Abstract]`,
  );
  const base = fields.join(q.kind === "broad" && !q.arm ? " OR " : " AND ");
  const counter =
    q.kind === "counter"
      ? ' AND ("no effect"[Title/Abstract] OR contradictory[Title/Abstract] OR "not associated"[Title/Abstract] OR inhibition[Title/Abstract] OR limitation[Title/Abstract])'
      : "";
  return `(${base})${counter} AND ("${start}"[dp] : "${cutoff}"[dp])`;
}

export const runInvestigation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data }): Promise<Result> => {
    const { askAiJson } = await import("../ai.server");
    const { esearch, efetch } = await import("../pubmed.server");
    const decade = data.decadePlan
      ? await (await import("./decade-discovery.server.ts")).validateDecadePath(data.decadePlan)
      : undefined;
    if (decade && (decade.end !== data.cutoff || decade.from.label !== data.a || decade.to.label !== data.c))
      throw new Error("Period or discovery endpoints changed");
    const useEngine =
      Boolean(data.enginePlan) ||
      (!data.live && !decade && process.env["INVESTIGATION_CORPUS"] === "knowledge-engine");
    const { queryMapService } = await import("../map-api.server");
    // Never silently switch literature sources between stages of one experiment.
    let revision: string | undefined = data.enginePlan?.revision;
    let retrievalProfile: string | undefined;
    const retrieval =
      data.enginePlan?.retrieval ?? process.env["INVESTIGATION_RETRIEVAL"] ?? "auto";
    const scope = data.enginePlan?.scope ?? "mesh";
    let validated: ValidatedPlan | undefined;
    if (data.enginePlan) {
      validated = await queryMapService<ValidatedPlan>("validate-plan", {
        revision: data.enginePlan.revision,
        cutoff: data.cutoff,
        path: data.enginePlan.path,
        novelOnly: data.enginePlan.novelOnly,
      });
      if (
        validated.revision !== data.enginePlan.revision ||
        validated.cutoff !== data.cutoff ||
        validated.plan.nodes[0]?.label !== data.a ||
        validated.plan.nodes.at(-1)?.label !== data.c ||
        JSON.stringify(validated.plan.nodes.map((n) => n.id)) !==
          JSON.stringify(data.enginePlan.path)
      )
        throw new Error("Invalid or changed discovery plan");
      if (retrieval !== "scan") {
        const status = await queryMapService<{
          status: string;
          manifest?: { revision: string; cutoff: number };
        }>("index-status", { cutoff: data.cutoff });
        if (
          status.status !== "ready" ||
          status.manifest?.revision !== validated.revision ||
          status.manifest.cutoff !== data.cutoff
        )
          throw new Error("Build an index for the selected cutoff before investigation");
      }
    }
    const { createPmcReader } = await import("../pmc-evidence.server");
    let integrityError = false;
    const deadline = Date.now() + 210_000;
    const result = await investigate(
      {
        a: data.a,
        c: data.c,
        cutoff: data.cutoff,
        plans: decade ? (data.mode.startsWith("graph") ? [decade.plan] : [])
          : validated ? (data.mode.startsWith("graph") ? [validated.plan] : []) : data.plans,
        mode: data.mode,
        language: data.language,
      },
      {
        enrich: createPmcReader(),
        retrieve: async (q, cutoff, limit) => {
          if (useEngine) {
            const result = await queryMapService<{
              papers: Paper[];
              revision: string;
              retrievalProfile?: string;
              request: string;
            }>("evidence", { ...q, cutoff, limit, retrieval, scope });
            if (!result.revision || (revision && revision !== result.revision)) {
              integrityError = true;
              throw new Error("Knowledge Engine corpus revision changed during investigation");
            }
            revision = result.revision;
            if (retrieval !== "auto" && !result.retrievalProfile) {
              integrityError = true;
              throw new Error("Knowledge Engine does not support requested retrieval profile");
            }
            if (retrievalProfile && retrievalProfile !== result.retrievalProfile) {
              integrityError = true;
              throw new Error("Knowledge Engine retrieval profile changed during investigation");
            }
            retrievalProfile = result.retrievalProfile;
            return {
              papers:
                scope === "text" ? result.papers.map((p) => ({ ...p, mesh: [] })) : result.papers,
              request: result.request,
            };
          }
          const start = decade?.start ?? 1800;
          const exact = (data.live || decade) && q.kind === "pair" && q.arm &&
            q.terms.every((t) => !/["\[\]]/.test(t));
          const request = exact
            ? q.terms.map((t) => '"' + t + '"[mh:noexp]').join(" AND ") +
              ` AND ("${start}"[dp] : "${cutoff}"[dp]) AND hasabstract[filter]`
            : pubmedQuery(q, cutoff, start);
          const ids = await esearch(request, limit);
          return { request, papers: (await efetch(ids)).filter((p) => ids.includes(p.pmid) &&
            (!decade || (p.year != null && p.year >= start && p.year <= cutoff))) };
        },
        model: async (_stage, system, prompt, validate) => {
          const remaining = deadline - Date.now();
          if (remaining <= 0) throw new Error("Tempo total de investigação atingido; tente novamente");
          const completion = await askAiJson(
            system,
            prompt,
            data.ai,
            data.ai?.mode === "free" ? undefined : data.apiKey,
            undefined, validate, Math.min(45_000, remaining),
          );
          const provenance = completion.provenance;
          return {
            data: completion.data,
            model: provenance.model,
            provider: provenance.provider,
            attempts: provenance.attempts.length,
          };
        },
      },
    );
    if (integrityError)
      throw new Error("Corpus or retrieval profile changed; investigation discarded");
    if (decade) result.archivePeriod = {
      start: decade.start, end: decade.end, revision: decade.revision,
      path: decade.path, directCooccurrence: decade.directCooccurrence, supports: decade.supports,
    };
    if (validated && data.enginePlan)
      result.discovery = {
        revision: validated.revision,
        cutoff: validated.cutoff,
        method: validated.method,
        path: data.enginePlan.path,
        directCooccurrence: validated.directCooccurrence,
        partialCorpus: validated.partialCorpus,
        retrievalProfile: retrievalProfile ?? null,
        scope,
        retrieval,
        novelOnly: data.enginePlan.novelOnly,
        supportPmids: validated.plan.arms,
        score: validated.plan.score,
      };
    return result;
  });
