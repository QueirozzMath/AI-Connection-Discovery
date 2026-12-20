import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const MeSH = z.string().regex(/^D\d{6,9}$/);
const Start = z.number().int().min(1800).max(2100);

export const queryDecadeNeighborhood = createServerFn({ method: "GET" })
  .validator(z.object({ start: Start, id: MeSH }))
  .handler(async ({ data }) => {
    const { decadeNeighborhood } = await import("./decade-discovery.server.ts");
    return decadeNeighborhood(data.start, data.id);
  });

export const discoverDecadePaths = createServerFn({ method: "POST" })
  .validator(z.object({ start: Start, a: MeSH, c: MeSH }).refine((input) => input.a !== input.c))
  .handler(async ({ data }) => {
    const { discoverDecade } = await import("./decade-discovery.server.ts");
    return discoverDecade(data.start, data.a, data.c);
  });
