import { AutoTokenizer, AutoModelForSequenceClassification, env } from "@huggingface/transformers";
import type { EvidenceAssessment } from "./evidence";

import { contexts, usableText } from "./edge-findings.ts";
export const modelId = "Xenova/nli-deberta-v3-xsmall";
export const sciId = "hitenn577/sciverify-nli-scifact-onnx";
export async function loadNli(id = modelId) {
  if (typeof window !== "undefined") {
    env.allowLocalModels = false;
    if (env.backends.onnx.wasm) {
      delete env.backends.onnx.wasm.wasmPaths;
      env.backends.onnx.wasm.numThreads = 1;
    }
  }
  const revision = id === sciId ? "18e9127613efc7f6925e0cbca5df8539ab756e85" : "main";
  const tokenizer = await AutoTokenizer.from_pretrained(id, { revision });
  const model = await AutoModelForSequenceClassification.from_pretrained(id, {
    revision,
    dtype: "q8",
    session_options: { intraOpNumThreads: 1 },
  });
  return async (premise: string, claim: string) => {
    const input = tokenizer(premise, { text_pair: claim });
    if (input.input_ids.dims[1]! > 512) return;
    const { logits } = await model(input);
    const raw = Array.from(logits.data as Float32Array);
    const ex = raw.map((v) => Math.exp(v - Math.max(...raw)));
    const scores = ex.map((v) => v / ex.reduce((a, b) => a + b, 0));
    const index = scores.indexOf(Math.max(...scores));
    const label = String(
      (model.config as { id2label?: Record<number, string> }).id2label?.[index],
    ).toLowerCase();
    if (!["entailment", "contradiction", "neutral"].includes(label))
      throw Error("Unknown NLI labels");
    return { label, score: scores[index]!, premise, claim };
  };
}
const sessions = new Map<string, ReturnType<typeof loadNli>>();
function session(science: boolean) {
  const id = science ? sciId : modelId;
  if (!sessions.has(id))
    sessions.set(
      id,
      loadNli(id).catch((error) => {
        sessions.delete(id);
        throw error;
      }),
    );
  return sessions.get(id)!;
}
export async function inferEdges(
  data: EvidenceAssessment,
  run?: Awaited<ReturnType<typeof loadNli>>,
  science = false,
) {
  const copy = structuredClone(data);
  for (const arm of copy.arms) {
    for (const p of arm.articles) {
      if (!usableText(p)) continue;
      const relevant = contexts(arm, p).windows;
      if (!relevant.length) continue;
      const premise = relevant.slice(-3).join(" […] ");
      const predict = run ?? (await session(science));
      const result = await predict(
        premise,
        `There is an association between ${arm.from} and ${arm.to}.`,
      );
      if (result) p.nli = result;
    }
  }
  return copy;
}

export async function checkClaim(premise: string, claim: string, science = false) {
  return (await session(science))(premise, claim);
}
