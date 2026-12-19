// Identical corpus, cutoff, textual retrieval and logical budgets in four P0 conditions.
// Run with --retrieval-only (no model) or a local Ollama model name. No external API.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  MODES,
  BUDGET,
  investigate,
  matchesTerm,
  eligible,
} from "../../src/lib/investigation/core.ts";
import { localModel, blinded } from "./benchmark.mjs";

const [source, output, model, seedRaw = "2027"] = process.argv.slice(2);
if (!source || !output || !model)
  throw new Error(
    "Usage: node engine-benchmark.mjs frozen-discovery.json output.json --retrieval-only|ollama-model [seed]",
  );
const base = new URL(process.env.MAP_API_URL ?? "http://127.0.0.1:8090");
if (base.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname))
  throw new Error("This benchmark requires a local knowledge engine");
const raw = readFileSync(source, "utf8"),
  dataset = JSON.parse(raw);
const seed = Number(seedRaw),
  stub = model === "--retrieval-only";
if (!Number.isSafeInteger(seed)) throw new Error("Provide an integer seed");
const adapter = async (path, data) => {
  const res = await fetch(new URL(path, base), {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.MAP_API_TOKEN
        ? { Authorization: "Bearer " + process.env.MAP_API_TOKEN }
        : {}),
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(path + " HTTP " + res.status);
  return res.json();
};
const status = await adapter("/index-status", { cutoff: dataset.cutoff });
if (
  status.status !== "ready" ||
  status.manifest.revision !== dataset.revision ||
  status.manifest.cutoff !== dataset.cutoff ||
  status.manifest.files["fts.sqlite"].sha256 !== dataset.index.files["fts.sqlite"].sha256 ||
  status.manifest.files["model.npz"].sha256 !== dataset.index.files["model.npz"].sha256
)
  throw new Error("Historical index does not match frozen manifest");
const runs = [],
  fullRuns = [];
let profile;
for (const t of dataset.cases) {
  const validated = await adapter("/validate-plan", {
    revision: dataset.revision,
    cutoff: t.cutoff,
    path: t.plans[0].nodes.map((n) => n.id),
    novelOnly: true,
  });
  if (JSON.stringify(validated.plan) !== JSON.stringify(t.plans[0]))
    throw new Error("Plan content changed");
  for (const mode of MODES) {
    const started = performance.now();
    let failure;
    const result = await investigate(
      {
        a: t.a,
        c: t.c,
        cutoff: t.cutoff,
        plans: mode.startsWith("graph") ? t.plans : [],
        language: "en",
        mode,
      },
      {
        retrieve: async (q, cutoff, limit) => {
          try {
            const r = await adapter("/evidence", {
              ...q,
              cutoff,
              limit,
              scope: "text",
              retrieval: "lexical",
            });
            if (
              r.revision !== dataset.revision ||
              !r.retrievalProfile.startsWith("text-lexical:") ||
              (profile && r.retrievalProfile !== profile) ||
              r.papers.length > limit ||
              r.papers.some((p) => !eligible(p, cutoff))
            )
              throw new Error("Invalid corpus/profile/evidence");
            profile = r.retrievalProfile;
            return { papers: r.papers.map((p) => ({ ...p, mesh: [] })), request: r.request };
          } catch (e) {
            failure = e;
            throw e;
          }
        },
        model: stub
          ? async (stage) => ({
              data:
                stage === "generate"
                  ? { candidates: [] }
                  : stage === "falsify"
                    ? { reviews: [] }
                    : { observations: [], queries: [] },
              model: "no-llm-stub",
              provider: "deterministic-stub",
              attempts: 1,
            })
          : localModel(model, seed),
      },
    );
    if (failure || result.receipts.some((r) => r.status !== "ok"))
      throw failure ?? new Error("Retrieval failure");
    if (
      result.receipts.length > BUDGET.initial + BUDGET.followup ||
      result.trace.length !== BUDGET.maxModelCalls
    )
      throw new Error("Budget violation");
    const nodes = t.plans[0].nodes.map((n) => ({ ...n, aliases: [] }));
    const coverage = nodes
      .slice(0, -1)
      .map(
        (n, i) =>
          result.papers.filter(
            (p) =>
              matchesTerm({ ...p, mesh: [] }, n) && matchesTerm({ ...p, mesh: [] }, nodes[i + 1]),
          ).length,
      );
    const row = {
      caseId: t.id,
      mode,
      seconds: Math.round(performance.now() - started) / 1000,
      queries: result.receipts.length,
      nonempty: result.receipts.filter((r) => r.pmids.length).length,
      papers: result.papers.length,
      armTextHits: coverage,
      armsWithTwoPapers: coverage.filter((n) => n >= 2).length,
      modelCalls: stub ? 0 : result.trace.reduce((n, r) => n + r.attempts, 0),
      stubStages: stub ? result.trace.length : 0,
      candidates: result.candidates.length,
      receipts: result.receipts.map((r) => ({ query: r.query, pmids: r.pmids, status: r.status })),
    };
    runs.push(row);
    if (!stub) fullRuns.push({ caseId: t.id, seed, mode, result });
    console.log(t.id, mode, JSON.stringify({ ...row, receipts: undefined }));
    // Save resumable evidence of completed runs; never conflate partial with complete.
    writeFileSync(
      output,
      JSON.stringify(
        {
          complete: false,
          revision: dataset.revision,
          cutoff: dataset.cutoff,
          profile,
          stub,
          model,
          seed,
          runs,
        },
        null,
        2,
      ) + "\n",
    );
  }
}
writeFileSync(
  output,
  JSON.stringify(
    {
      complete: true,
      revision: dataset.revision,
      cutoff: dataset.cutoff,
      profile,
      datasetSha256: createHash("sha256").update(raw).digest("hex"),
      stub,
      model,
      seed,
      runs,
    },
    null,
    2,
  ) + "\n",
);
if (!stub) {
  const review = blinded(fullRuns, seed);
  writeFileSync(output + ".private-runs.json", JSON.stringify(fullRuns, null, 2));
  writeFileSync(output + ".blind.json", JSON.stringify(review.items, null, 2));
  writeFileSync(output + ".key.json", JSON.stringify(review.key, null, 2));
}
