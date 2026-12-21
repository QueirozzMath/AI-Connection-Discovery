import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/lib/hypothesis.functions.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const paper = (id) => ({ pmid: id, year: 2010, title: "Study", abstract: "Evidence ".repeat(20) });
const assessment = {
  status: "ready",
  arms: [
    { from: "Alpha", to: "Beta", articles: [paper("123456"), paper("123457")] },
    { from: "Beta", to: "Omega", articles: [paper("123457"), paper("123458")] },
  ],
  checkedAt: "now",
  pathsChecked: 1,
  quality: 0.4,
  minimum: 2,
  reason: "ok",
};
const terms = ["Alpha", "Beta", "Omega"].map((label, i) => ({ id: `D${i}`, label, aliases: [] }));
const input = {
  a: "Alpha",
  c: "Omega",
  intermediaries: ["Beta"],
  prob: 0.5,
  cutoffYear: 2014,
  apiKey: "valid-key-for-test-session",
  expanded: false,
  plans: [
    {
      nodes: terms,
      arms: [
        ["123456", "123457"],
        ["123457", "123458"],
      ],
    },
  ],
};
const output = {
  readings: [1, 2].map((arm, i) => ({
    arm,
    pmid: ["123456", "123457"][i],
    excerpt: "Evidence Evidence",
    observation: "Context",
    limitation: "Unknown",
  })),
  decision: "propose",
  documented_evidence: "PMID 123456",
  extrapolations: "Assumption",
  context_compatibility: "Uncertain",
  contradictions: "Not assessed",
  references: ["123456", "123457", "123458"],
  title: "Test",
  hypothesis: "Hypothesis",
  mechanism: "Mechanism",
  bridge_reasoning: "Bridge",
  testable_prediction: "Experiment",
  experiment: "Controlled experiment",
  potential_applications: "Potential applications",
  next_steps: "Obtain evidence",
  skeptic_critique: "Critique",
  confidence: 0.3,
  novelty: "baixa",
  innovation_value: "Experimental",
  falsification: "Control",
  evidence_limitations: "Limited",
};
function load(status = "ready", response = output, verificationArticles = [], pmc = new Map()) {
  let calls = 0;
  let evidenceArgs;
  const auditedPath = ["D000001","D000002","D000003"];
  const auditedPlan={nodes:terms.map((n,i)=>({...n,id:auditedPath[i]})),arms:[[],[]]};
  let lastSystem = "";
  let lastPrompt = "";
  const module = { exports: {} };
  const context = {
    exports: module.exports,
    module,
    require: (id) => {
      if (id === "@tanstack/react-start")
        return {
          createServerFn: () => {
            let validator = (x) => x;
            const builder = {
              validator(fn) {
                validator = fn;
                return builder;
              },
              inputValidator(fn) {
                validator = fn;
                return builder;
              },
              handler(fn) {
                return async (raw) => fn({ data: validator(raw) });
              },
            };
            return builder;
          },
        };
      if (id === "./pmc-evidence") return require("../src/lib/pmc-evidence.ts");
      if (id === "./pmc-evidence.server") return { createPmcReader: () => async () => pmc };
      if (id === "./hypothesis-schema") return require("../src/lib/hypothesis-schema.ts");
      if (id === "./research-intent.ts") return require("../src/lib/research-intent.ts");
      if (id === "./ai-settings") return require("../src/lib/ai-settings.ts");
      if (id === "./ai.server")
        return {
          resolveGeminiKey: () => "test-key",
          geminiConfiguration: () => ({ model: "test-model" }),
          askAiJson: async (system, prompt) => {
            calls++;
            lastSystem = system;
            lastPrompt = prompt;
            if (!system.includes("avaliador científico")) assert.match(system, /INTERNAL/);
            assert.match(prompt, /123456/);
            return {
              data: system.includes("FIRST AGENT:") ? { text: "Proposta preliminar: PMID 123456, hipótese condicional." } : response,
              provenance: { model: "test-model", provider: "test", mode: "free", attempts: [] },
            };
          },
        };
      if (id === "./evidence-quality.ts") return require("../src/lib/evidence-quality.ts");
      if (id === "./pubmed.server")
        return { coOccurrenceArticles: async () => verificationArticles };
      if (id === "./discovery-manifesto.server")
        return { manifestoPrompt: () => "INTERNAL INSTRUCTIONS" };
      if (id === "./investigation/decade-discovery.server") return {validateDecadePath: async ref => { assert.equal(ref.revision,"test-atlas"); return {start:2000,end:2014,from:{label:"Alpha"},to:{label:"Omega"},plan:auditedPlan,directCooccurrence:3}; }};
      if (id === "./evidence.server")
        return {
          assessPlans: async (...args) => {evidenceArgs=args;return {...assessment,status};},
          validateCitations: require("../src/lib/evidence.server.ts").validateCitations,
        };
      return require(id);
    },
  };
  vm.runInNewContext(js, context);
  return {
    evidence: module.exports.checkEvidence,
    evidenceArgs: () => evidenceArgs,
    verify: module.exports.verifyHypothesis,
    fn: module.exports.generateHypothesis,
    calls: () => calls,
    system: () => lastSystem,
    prompt: () => lastPrompt,
  };
}
test("generation rechecks the evidence gate on the server before calling the LLM", async () => {
  const app = load("pending");
  await assert.rejects(app.fn(input));
  assert.equal(app.calls(), 0);
});
test("a generated proposal retains verified paths, modality and allowed references", async () => {
  const app = load();
  const r = await app.fn(input);
  assert.equal(r.evidence_assessment.status, "ready");
  assert.equal(r.model, "test-model");
  assert.equal(app.calls(), 2);
  assert.equal(r.dialogue.length, 2);
  assert.equal(r.evidence_seen.bridges[0].ab.length, 2);
});
test("unprovided references and missing edge citations are rejected", async () => {
  await assert.rejects(
    load("ready", { ...output, references: ["999999", "123456", "123457"] }).fn(input),
    /Referência/,
  );
  await assert.rejects(
    load("ready", { ...output, references: ["123456", "123456", "123456"] }).fn(input),
    /todas as ligações/,
  );
});
test("client cannot smuggle a longer chain into normal mode or change its endpoints", async () => {
  const bad = {
    ...input,
    plans: [
      { ...input.plans[0], nodes: [{ ...terms[0], label: "Different" }, terms[1], terms[2]] },
    ],
  };
  const app = load();
  await assert.rejects(app.fn(bad));
  assert.equal(app.calls(), 0);
});

test("experiment, applications and next steps must be generated as separate fields", async () => {
  const { experiment, ...incomplete } = output;
  await assert.rejects(load("ready", incomplete).fn(input), /inválida nos campos: experiment/);
  const result = await load().fn(input);
  assert.equal(result.experiment, "Controlled experiment");
  assert.equal(result.potential_applications, "Potential applications");
  assert.equal(result.next_steps, "Obtain evidence");
});

test("new reports follow the selected language without translating identifiers or enums", async () => {
  const app = load();
  const result = await app.fn({ ...input, language: "en" });
  assert.equal(result.language, "en");
  assert.equal(result.novelty, "baixa");
  assert.match(app.system(), /OUTPUT LANGUAGE: English/);
  assert.deepEqual(Array.from(result.references), output.references);
});

test("numeric PMIDs and explicit percentage confidence are normalized without adding facts", async () => {
  const r = await load("ready", {
    ...output,
    references: [123456, 123457, 123458],
    confidence: "30%",
    novelty: "low",
  }).fn(input);
  assert.equal(r.confidence, 0.3);
  assert.deepEqual(Array.from(r.references), output.references);
});
test("two distinct references can support both verified arms without an arbitrary third citation", async () => {
  const r = await load("ready", { ...output, references: ["123456", "123457"] }).fn(input);
  assert.equal(r.references.length, 2);
});
test("missing fields are identified instead of publishing an incomplete report", async () => {
  await assert.rejects(
    load("ready", { ...output, mechanism: undefined, confidence: 45 }).fn(input),
    /mechanism.*confidence/,
  );
});
test("rejects an invented quotation or a quotation attributed to another arm", async () => {
  const r = output.readings;
  await assert.rejects(
    load("ready", { ...output, readings: [{ ...r[0], excerpt: "Invented quotation" }, r[1]] }).fn(
      input,
    ),
    /trecho/,
  );
  await assert.rejects(
    load("ready", { ...output, readings: [{ ...r[0], arm: 2 }, r[1]] }).fn(input),
    /trecho/,
  );
});

const verificationInput = {
  a: "Alpha",
  c: "Omega",
  cutoffYear: 2014,
  hypothesis: "Test hypothesis",
  mechanism: "Test mechanism",
  prediction: "Test prediction",
};
const laterArticles = [paper("123456"), paper("123457")].map((a) => ({ ...a, year: 2016 }));
const confirmed = {
  verdict: "confirmada",
  rationale: "PMID 123456 supports the specified finding.",
  supporting_pmids: ["123456"],
  contradicting_pmids: [],
  first_year: 2015,
};
test("later verification requires documentary support and derives the date from that support", async () => {
  const app = load("ready", confirmed, laterArticles);
  const r = await app.verify(verificationInput);
  assert.equal(r.first_year, 2016);
  await assert.rejects(
    load("ready", { ...confirmed, supporting_pmids: [] }, laterArticles).verify(verificationInput),
    /veredito/,
  );
  await assert.rejects(
    load("ready", { ...confirmed, verdict: "refutada" }, laterArticles).verify(verificationInput),
    /veredito/,
  );
});
test("later verification rejects narrative hallucinations and contradictory citation attribution", async () => {
  await assert.rejects(
    load("ready", { ...confirmed, rationale: "PMID 999999 supports this." }, laterArticles).verify(
      verificationInput,
    ),
    /identificador/,
  );
  await assert.rejects(
    load("ready", { ...confirmed, contradicting_pmids: ["123456"] }, laterArticles).verify(
      verificationInput,
    ),
    /mesma referência/,
  );
});
test("later verification excludes unavailable abstracts, future-ineligible dates and retracted records before calling AI", async () => {
  const app = load("ready", confirmed, [
    { ...laterArticles[0], abstract: "" },
    { ...laterArticles[1], publication_types: ["Retracted Publication"] },
    { ...laterArticles[0], year: 2010 },
  ]);
  const r = await app.verify(verificationInput);
  assert.equal(r.verdict, "sem_evidencia");
  assert.equal(app.calls(), 0);
  assert.match(r.rationale, /limitada/);
});

test("PMC excerpts are sent and validated while full-text passages stay off the saved report", async () => {
  const excerpt = "Participants reported increased walking tolerance after follow-up";
  const passages = "Results. " + excerpt + ". Additional private-to-this-request passage.";
  const result = { ...output, readings: [{ ...output.readings[0], excerpt }, output.readings[1]] };
  const pmc = new Map([
    ["123456", { source: { pmid: "123456", source: "pmc", pmcid: "PMC111" }, passages }],
    ["123457", { source: { pmid: "123457", source: "abstract", reason: "unavailable" }, passages: "" }],
  ]);
  const harness = load("ready", result, [], pmc);
  const report = await harness.fn(input);
  assert.ok(harness.prompt().includes(passages));
  assert.match(harness.prompt(), /Abstract-only evidence/);
  assert.equal(report.readings[0].excerpt, excerpt);
  assert.equal(report.evidence_sources[0].pmcid, "PMC111");
  assert.ok(!JSON.stringify(report).includes("Additional private-to-this-request passage"));
});

 test("audited generation and evidence both revalidate the full graph path and exact period", async () => {
  const app=load();
  const data={...input,plans:[],decadePlan:{start:2000,revision:"test-atlas",path:["D000001","D000002","D000003"]}};
  await app.evidence(data);
  assert.equal(app.evidenceArgs()[2],2000);
  assert.equal(app.evidenceArgs()[3],true);
  assert.equal(app.evidenceArgs()[0][0].nodes[1].id,"D000002");
  await app.fn(data);
  assert.match(app.system(), /A–C possui 3 coocorrências/);
  assert.equal(app.evidenceArgs()[2],2000);
  await assert.rejects(app.fn({...data,cutoffYear:2020}), /Período ou extremos/);
 });
