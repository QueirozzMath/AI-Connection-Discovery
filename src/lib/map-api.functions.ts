import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { MapArticles, MapCatalog, TemporalGraph } from "./map-api-types";

const Period = z.object({
  start: z.number().int().min(1800).max(3000),
  end: z.number().int().min(1800).max(3000),
});
export const mapCatalog = createServerFn({ method: "GET" }).handler(
  async (): Promise<MapCatalog | null> => {
    try {
      const { queryMapService } = await import("./map-api.server");
      return await queryMapService<MapCatalog>("metadata");
    } catch {
      return null;
    }
  },
);
export const mapPeriodGraph = createServerFn({ method: "POST" })
  .validator((input: unknown) => Period.parse(input))
  .handler(async ({ data }): Promise<TemporalGraph> => {
    const { queryMapService } = await import("./map-api.server");
    return queryMapService<TemporalGraph>("graph", data);
  });
export const mapArticles = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    Period.extend({
      meshIds: z.array(z.string().min(1).max(24)).max(4500),
      cursor: z.string().max(40).nullable().optional(),
    }).parse(input),
  )
  .handler(async ({ data }): Promise<MapArticles> => {
    const { queryMapService } = await import("./map-api.server");
    return queryMapService<MapArticles>("articles", data);
  });

export interface IndexedSearchResult {
  papers: {
    pmid: string;
    year: number;
    title: string;
    abstract: string;
    publication_types: string[];
    mesh: { id: string; label: string }[];
  }[];
  revision: string;
  indexCutoff: number;
  mode: "lexical" | "semantic" | "hybrid";
  query: string;
  encoder: string;
  interpretation: string;
}

export const mapSearchIndex = createServerFn({ method: "GET" }).handler(
  async (): Promise<{
    status: "ready" | "missing";
    documents?: number;
    cutoff?: number;
    revision?: string;
  } | null> => {
    try {
      const { queryMapService } = await import("./map-api.server");
      const data = await queryMapService<{
        status: "ready" | "missing";
        manifest?: { documents: number; cutoff: number; revision: string };
      }>("search-index");
      return data.manifest
        ? {
            status: data.status,
            documents: data.manifest.documents,
            cutoff: data.manifest.cutoff,
            revision: data.manifest.revision,
          }
        : { status: data.status };
    } catch {
      return null;
    }
  },
);
export const mapIndexedSearch = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        query: z.string().trim().min(1).max(500),
        cutoff: z.number().int().min(1800).max(2100),
        mode: z.enum(["lexical", "semantic", "hybrid"]),
        limit: z.number().int().min(1).max(50),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<IndexedSearchResult> => {
    const { queryMapService } = await import("./map-api.server");
    return queryMapService<IndexedSearchResult>("search", data);
  });
