import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
const label = z
  .string()
  .trim()
  .max(200)
  .regex(/^[^"\[\]\r\n]*$/);
const input = z
  .object({
    a: label.min(1),
    b: label,
    c: label.min(1),
    cutoff: z.number().int().min(1800).max(new Date().getFullYear()),
  })
  .refine((x) => new Set([x.a, x.b, x.c]).size === 3);
export const analyzeLiveGraph = createServerFn({ method: "POST" })
  .validator((v: unknown) => input.parse(v))
  .handler(async ({ data }) => {
    const { liveGraph } = await import("./live-graph.server");
    return liveGraph(data);
  });
