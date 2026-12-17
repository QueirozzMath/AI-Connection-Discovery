// Node 24+; run the four conditions on a frozen corpus using one local Ollama model.
// Importable retrieval/metrics utilities; no paid API or network other than loopback.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { MODES, investigate, eligible } from "../../src/lib/investigation/core.ts";

const tokenize = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
export function frozenRetriever(papers, cutoff) {
  const corpus = [
    ...new Map(papers.filter((p) => eligible(p, cutoff)).map((p) => [p.pmid, p])).values(),
  ];
  const documents = corpus.map((p) => {
    const tokens = tokenize(p.title + " " + p.abstract),
      counts = new Map();
    for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
    return { p, counts, length: tokens.length };
  });
  const df = new Map();
  for (const d of documents) for (const t of d.counts.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const avg = documents.reduce((s, d) => s + d.length, 0) / Math.max(1, documents.length) || 1;
  const rank = (q, year, limit) => {
    if (year !== cutoff) throw new Error("Frozen cutoff mismatch");
    const terms = q.terms.map(tokenize).filter((t) => t.length),
      tokens = [...new Set(terms.flat())];
    const negative = ["no", "not", "contradictory", "inhibition", "limitation", "null", "negative"];
    const scored = documents
      .filter((d) => {
        const matches = terms.map((term) => term.every((t) => d.counts.has(t)));
        return q.kind === "broad" && !q.arm
          ? matches.some(Boolean)
          : matches.every(Boolean) &&
              (q.kind !== "counter" || negative.some((t) => d.counts.has(t)));
      })
      .map((d) => {
        let score = 0;
        for (const t of tokens) {
          const f = d.counts.get(t) ?? 0,
            idf = Math.log(
              1 + (documents.length - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5),
            );
          score += (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.length) / avg));
        }
        return { p: d.p, score };
      })
      .sort((a, b) => b.score - a.score || a.p.pmid.localeCompare(b.p.pmid));
    return {
      papers: scored.slice(0, limit).map((x) => x.p),
      request: "frozen-bm25 " + JSON.stringify({ kind: q.kind, terms: q.terms }),
    };
  };
  return async (q, year, limit) => rank(q, year, limit);
}
export function localModel(model, seed) {
  if (!model || !Number.isInteger(seed)) throw new Error("Provide fixed model and integer seed.");
  return async (_stage, system, prompt) => {
    const response = await fetch("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(240000),
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        options: { temperature: 0, seed, num_ctx: 32768, num_predict: 8192 },
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!response.ok) throw new Error("Ollama HTTP " + response.status);
    const body = await response.json();
    if (body.done_reason === "length") throw new Error("Truncated model output");
    return {
      data: JSON.parse(body.message.content),
      model: body.model ?? model,
      provider: "ollama-local",
      attempts: 1,
      inputTokens: body.prompt_eval_count,
      outputTokens: body.eval_count,
    };
  };
}
export async function runCases(dataset, makeModel, seed = 2027) {
  if (!dataset.revision || !Array.isArray(dataset.cases) || !dataset.cases.length)
    throw new Error("Missing frozen revision/cases");
  const runs = [];
  const caseIds = new Set();
  for (const t of dataset.cases) {
    if (
      !t.id ||
      caseIds.has(t.id) ||
      !Array.isArray(t.papers) ||
      !t.plans?.length ||
      !t.planRevision
    )
      throw new Error("Every case needs a unique id, corpus and pre-cutoff plan revision");
    caseIds.add(t.id);
    for (const mode of MODES) {
      try {
        const result = await investigate(
          { a: t.a, c: t.c, cutoff: t.cutoff, plans: t.plans, language: "en", mode },
          { retrieve: frozenRetriever(t.papers, t.cutoff), model: makeModel(seed) },
        );
        runs.push({ caseId: t.id, seed, mode, result });
      } catch (e) {
        runs.push({ caseId: t.id, seed, mode, error: String(e?.message ?? e) });
      }
    }
  }
  return runs;
}
export function blinded(runs, seed) {
  const order = runs
    .filter((r) => r.result)
    .flatMap((r) =>
      r.result.candidates.map((c) => {
        const review = r.result.reviews.find((v) => v.candidate === c.id);
        const code = createHash("sha256")
          .update(JSON.stringify([r.seed ?? seed, r.caseId, r.mode, c.id]))
          .digest("hex")
          .slice(0, 18);
        return {
          key: { code, caseId: r.caseId, seed: r.seed, mode: r.mode, id: c.id },
          item: {
            code,
            question: r.result.pair,
            cutoff: r.result.cutoff,
            title: c.title,
            hypothesis: c.hypothesis,
            alternative: c.alternative,
            prediction: c.prediction,
            comparator: c.comparator,
            outcome: c.outcome,
            falsifier: c.falsifier,
            evidence: r.result.notes
              .filter((n) => c.notes.includes(n.id))
              .map((n) => ({ pmid: n.pmid, excerpt: n.excerpt, observation: n.observation })),
            // Separate human adjudication; model's judgement and method hidden.
            novelty: null,
            grounding: null,
            testability: null,
            interestingness: null,
            duplicate: null,
            reviewer: "",
          },
          review,
        };
      }),
    )
    .sort((a, b) => a.key.code.localeCompare(b.key.code));
  return { items: order.map((x) => x.item), key: order.map((x) => x.key) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [source, model, dir = "research/investigation/local-results", seedRaw = "2027"] =
    process.argv.slice(2);
  if (!source || !model) {
    console.error(
      "Usage: node research/investigation/benchmark.mjs frozen.json ollama-model output-dir seed",
    );
    process.exit(2);
  }
  const seed = Number(seedRaw),
    raw = readFileSync(source, "utf8"),
    dataset = JSON.parse(raw);
  const runs = await runCases(dataset, (s) => localModel(model, s), seed);
  mkdirSync(dir, { recursive: true });
  const review = blinded(runs, seed);
  writeFileSync(
    resolve(dir, "runs.json"),
    JSON.stringify(
      {
        revision: dataset.revision,
        datasetSha256: createHash("sha256").update(raw).digest("hex"),
        model,
        seed,
        runs,
      },
      null,
      2,
    ),
  );
  writeFileSync(resolve(dir, "review-blinded.json"), JSON.stringify(review.items, null, 2));
  writeFileSync(resolve(dir, "review-key-private.json"), JSON.stringify(review.key, null, 2));
  console.log(
    JSON.stringify({
      runs: runs.length,
      errors: runs.filter((r) => r.error).length,
      reviewItems: review.items.length,
      dir,
    }),
  );
}
