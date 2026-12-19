import type { Plan, Term } from "./core";

export type DiscoveryTerm = Term & { evidenceArticles: number };
export type DiscoveryPlan = Plan & {
  score: number;
  hops: number;
  distinctPmids: number;
  edgeMetrics: { support: number; npmi: number; reliability: number; edgeScore: number }[];
};
export type DiscoveryResult = {
  revision: string;
  cutoff: number;
  method: string;
  anchor: Term;
  target: Term | null;
  novelOnly: boolean;
  partialCorpus: boolean;
  eligibleCorpus: number;
  status: string;
  directCooccurrence: number | null;
  candidates: { target: Term; directCooccurrence: number; score: number; plans: DiscoveryPlan[] }[];
};
export type EnginePlanRef = {
  revision: string;
  path: string[];
  novelOnly: boolean;
  retrieval: "lexical" | "hybrid" | "scan";
  scope: "text" | "mesh";
};
export type ValidatedPlan = {
  revision: string;
  cutoff: number;
  method: string;
  directCooccurrence: number;
  partialCorpus: boolean;
  plan: DiscoveryPlan;
};
