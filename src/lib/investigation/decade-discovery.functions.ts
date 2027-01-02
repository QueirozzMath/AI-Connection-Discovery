import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const MeSH = z.string().regex(/^D\d{6,9}$/);
const Start = z.union([z.literal(0), z.number().int().min(1800).max(2100)]);

export const queryDecadeNeighborhood = createServerFn({ method: "GET" })
  .validator(z.object({ start: Start, id: MeSH }))
  .handler(async ({ data }) => {
    const { decadeNeighborhood } = await import("./decade-discovery.server.ts");
    return decadeNeighborhood(data.start, data.id);
  });

export const discoverDecadePaths = createServerFn({ method: "POST" })
  .validator(z.object({ start: Start, a: MeSH, c: MeSH, preferredBridge: MeSH.optional(), maxEdges: z.number().int().min(2).max(4).optional(), focus:z.boolean().optional(),frontierOffset: z.number().int().min(0).max(100).optional() }).refine((input) => input.a !== input.c))
  .handler(async ({ data }) => {
    const { discoverDecade } = await import("./decade-discovery.server.ts");
    return discoverDecade(data.start, data.a, data.c, data.maxEdges, data.frontierOffset, data.preferredBridge,data.focus);
  });

export const validateTemporalPair = createServerFn({ method: "POST" })
  .validator(z.object({ start: Start, future: Start, a: MeSH, b: MeSH, c: MeSH }))
  .handler(async ({ data }) => {
    const { compareDecadePair } = await import("./decade-discovery.server");
    return compareDecadePair(data.start, data.future, data.a, data.b, data.c);
  });

export const discoverOpenPaths = createServerFn({ method: "POST" })
  .validator(z.object({ start: Start, a: MeSH, focus:z.boolean().optional(),frontierOffset: z.number().int().min(0).max(100).optional() }))
  .handler(async ({data}) => {
    const { discoverOpenDecade } = await import("./decade-discovery.server.ts");
    return discoverOpenDecade(data.start,data.a,data.frontierOffset,data.focus);
  });
