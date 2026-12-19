// Scores blinded human reviews, not LLM self-ratings. Experimental unit = task/seed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { MODES } from "../../src/lib/investigation/core.ts";
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
// Repeated model seeds stay together when resampling a scientific question.
export function caseEstimate(cells, values) {
  const groups = new Map();
  cells.forEach(({ unit }, i) => {
    const [id] = JSON.parse(unit);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(values[i]);
  });
  const x = [...groups.values()].map(mean);
  const n = x.length;
  const result = { cases: n, estimate: mean(x), percentile95: null };
  if (n < 2) return result;
  let state = 2027;
  const samples = Array.from({ length: 5000 }, () => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      sum += x[Math.floor((state / 2 ** 32) * n)];
    }
    return sum / n;
  }).sort((a, b) => a - b);
  result.percentile95 = [samples[124], samples[4874]];
  return result;
}

export function scoreRuns(runs, key, ratings) {
  const byCode = new Map(key.map((k) => [k.code, k]));
  if (byCode.size !== key.length ||
      new Set(key.map(k => JSON.stringify([k.caseId, k.seed, k.mode, k.id]))).size !== key.length)
    throw new Error("Ambiguous review key");
  const scored = new Map(),
    reviewerKeys = new Set();
  for (const r of ratings) {
    if (
      !byCode.has(r.code) ||
      typeof r.reviewer !== "string" ||
      !r.reviewer.trim() ||
      !["novelty", "grounding", "testability", "interestingness"].every(
        (k) => Number.isInteger(r[k]) && r[k] >= 1 && r[k] <= 5,
      ) ||
      typeof r.duplicate !== "boolean"
    )
      throw new Error("Incomplete or invalid blinded review: " + r.code);
    const rk = JSON.stringify([r.code, r.reviewer.trim()]);
    if (reviewerKeys.has(rk)) throw new Error("Duplicate reviewer rating");
    reviewerKeys.add(rk);
    const list = scored.get(r.code) ?? [];
    list.push(r);
    scored.set(r.code, list);
  }
  const cells = [],
    excluded = [];
  const groups = new Map();
  for (const r of runs) {
    const id = JSON.stringify([r.caseId, r.seed]),
      list = groups.get(id) ?? [];
    list.push(r);
    groups.set(id, list);
  }
  for (const [unit, group] of groups) {
    if (
      group.length !== 4 ||
      MODES.some((m) => !group.some((r) => r.mode === m)) ||
      group.some(
        (r) =>
          !r.result ||
          r.result.receipts.length !== 6 ||
          r.result.trace.length !== 5 ||
          r.result.receipts.some((q) => q.status === "error"),
      )
    ) {
      excluded.push({ unit, reason: "incomplete/error or unequal query/stage budget" });
      continue;
    }
    const models = new Set(
      group.flatMap((r) => r.result.trace.map((t) => t.provider + "/" + t.model)),
    );
    if (models.size !== 1 || group.some((r) => r.result.trace.some((t) => t.attempts !== 1))) {
      excluded.push({ unit, reason: "model/provider or attempt mismatch" });
      continue;
    }
    const cell = { unit };
    for (const r of group) {
      let useful = 0;
      for (const c of r.result.candidates) {
        const code = key.find(
          (k) => k.caseId === r.caseId && k.seed === r.seed && k.mode === r.mode && k.id === c.id,
        )?.code;
        const reviews = scored.get(code);
        if (!reviews || new Set(reviews.map((v) => v.reviewer)).size < 2)
          throw new Error("Need two blinded human reviewers for " + code);
        if (
          ["novelty", "grounding", "testability"].every(
            (k) => mean(reviews.map((v) => v[k])) >= 4,
          ) &&
          reviews.every((v) => !v.duplicate)
        )
          useful++;
      }
      cell[r.mode] = {
        useful,
        perQuery: useful / r.result.receipts.length,
        proposals: r.result.candidates.length,
        inputChars: r.result.trace.reduce((s, t) => s + t.inputChars, 0),
        outputChars: r.result.trace.reduce((s, t) => s + t.outputChars, 0),
        inputTokens: r.result.trace.every((t) => Number.isInteger(t.inputTokens))
          ? r.result.trace.reduce((s, t) => s + t.inputTokens, 0)
          : null,
        outputTokens: r.result.trace.every((t) => Number.isInteger(t.outputTokens))
          ? r.result.trace.reduce((s, t) => s + t.outputTokens, 0)
          : null,
        uniquePapers: r.result.papers.length,
      };
    }
    cells.push(cell);
  }
  const contrast = cells.map(
    (c) =>
      c["graph-adaptive"].perQuery -
      c["graph-static"].perQuery -
      (c["text-adaptive"].perQuery - c["text-static"].perQuery),
  );
  return {
    completePairedUnits: cells.length,
    excluded,
    meanUsefulPerQuery: Object.fromEntries(
      MODES.map((m) => [m, mean(cells.map((c) => c[m].perQuery))]),
    ),
    interaction: mean(contrast),
    caseWeighted: {
      interaction: caseEstimate(cells, contrast),
      graphVsTextAdaptive: caseEstimate(cells, cells.map(
        c => c["graph-adaptive"].perQuery - c["text-adaptive"].perQuery,
      )),
      graphVsTextStatic: caseEstimate(cells, cells.map(
        c => c["graph-static"].perQuery - c["text-static"].perQuery,
      )),
    },
    pairedContrasts: contrast,
    cells,
    caveat:
      "Equal logical search/model-stage caps, not equal context tokens; report character counts and model attempt counts. Exploratory complete cases. Percentile intervals resample questions, conditional on reviewers. Small samples and related questions limit interpretation.",
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [runFile, keyFile, ratingFile] = process.argv.slice(2);
  if (!ratingFile) {
    console.error("Usage: node score.mjs runs.json review-key-private.json combined-ratings.json");
    process.exit(2);
  }
  const read = (f) => JSON.parse(readFileSync(f, "utf8"));
  const input = read(runFile);
  console.log(
    JSON.stringify(scoreRuns(Array.isArray(input) ? input : input.runs, read(keyFile), read(ratingFile)), null, 2),
  );
}
