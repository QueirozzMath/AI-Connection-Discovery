import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { DiscoveryResult, DiscoveryTerm } from "./engine-types";
const Mid = z.string().regex(/^D\d{6,9}$/);
const Revision = z.string().regex(/^[a-f0-9]{64}$/);
const Cutoff = z.number().int().min(1800).max(2100);
export const engineConcepts = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({ query: z.string().trim().min(1).max(200), cutoff: Cutoff, revision: Revision })
      .parse(input),
  )
  .handler(
    async ({ data }): Promise<{ revision: string; cutoff: number; items: DiscoveryTerm[] }> => {
      const { queryMapService } = await import("../map-api.server");
      return queryMapService("concepts", { ...data, limit: 15 });
    },
  );
export const discoverEnginePaths = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({
        a: Mid,
        c: Mid.optional(),
        cutoff: Cutoff,
        revision: Revision,
        maxHops: z.number().int().min(2).max(4),
        novelOnly: z.boolean(),
      })
      .refine((x) => x.a !== x.c)
      .parse(input),
  )
  .handler(async ({ data }): Promise<DiscoveryResult> => {
    const { queryMapService } = await import("../map-api.server");
    return queryMapService("discover", { ...data, limit: 8 });
  });
