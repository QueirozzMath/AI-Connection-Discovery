import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PUBMED_PAGE_SIZE, PUBMED_SEARCH_WINDOW } from "./pubmed-search";

const year = z.number().int().min(1000).max(3000).optional();
const input = z
  .object({
    term: z.string().trim().min(1).max(1600),
    includeMesh: z.boolean().optional(),
    sort: z.enum(["relevance", "pub_date"]).optional(),
    from: year,
    to: year,
    offset: z.number().int().nonnegative().lt(PUBMED_SEARCH_WINDOW).multipleOf(PUBMED_PAGE_SIZE),
  })
  .refine((v) => v.from === undefined || v.to === undefined || v.from <= v.to);

export const findPubmedArticles = createServerFn({ method: "POST" })
  .validator((value: unknown) => input.parse(value))
  .handler(async ({ data }) => {
    const { searchPubmedIndex } = await import("./pubmed.server");
    return searchPubmedIndex(data);
  });
