import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
const year = z.number().int().min(1000).max(3000).nullable();
const query = z
  .object({
    terms: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(200)
          .regex(/^[^"\[\]\r\n]+$/),
      )
      .min(1)
      .max(2),
    from: year,
    to: year,
    field: z.enum(["mesh", "text"]),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to);
export const measureMap = createServerFn({ method: "POST" })
  .validator((v: unknown) => query.parse(v))
  .handler(async ({ data }) => {
    const { measure } = await import("./pubmed-map.server");
    return measure(data);
  });
export const suggestMap = createServerFn({ method: "POST" })
  .validator((v: unknown) => query.parse(v))
  .handler(async ({ data }) => {
    const { neighbors } = await import("./pubmed-map.server");
    return neighbors(data);
  });
