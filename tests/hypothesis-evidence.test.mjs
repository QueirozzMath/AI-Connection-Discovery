import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url);
class FreePoolError extends Error { attempts = [{provider:"test",model:"test",outcome:"quota",elapsedMs:2}]; }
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
      if (id === "./bibliometric") return require("../src/lib/bibliometric.ts");
      if (id === "./pmc-evidence") return require("../src/lib/pmc-evidence.ts");
      if (id === "./pmc-evidence.server") return { createPmcReader: () => async () => pmc };
      if (id === "./hypothesis-schema") return require("../src/lib/hypothesis-schema.ts");
      if (id === "./research-intent.ts") return require("../src/lib/research-intent.ts");
      if (id === "./ai-settings") return require("../src/lib/ai-settings.ts");
      if (id === "./ai.server")
        return {
          FreePoolError,
          resolveGeminiKey: () => "test-key",
          geminiConfiguration: () => ({ model: "test-model" }),
          askAiJson: async (system, prompt) => {
            calls++;
            if (response instanceof Error) throw response;
            lastSystem = system;
            lastPrompt = prompt;
            if (!system.includes("avaliador científico") && !system.startsWith("Assess only")) assert.match(system, /INTERNAL/);
            assert.match(prompt, /123456/);
            return {
              data: system.includes("FIRST AGENT:") ? { text: "Proposta preliminar: PMID 123456, hipótese condicional." } : response,
              provenance: { model: "test-model", provider: "test", mode: "free", attempts: [] },
            };
          },
        };
      if (id === "./evidence-quality.ts") return require("../src/lib/evidence-quality.ts");
      if (id === "./later-literature.server") return { laterLiterature: async () => ({ articles: verificationArticles, status: "searched", through: "2026-12-31", queries: [] }) };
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
  const r = await app.fn({ ...input, ai: { mode: "free", generation: "dialogue" } });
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

test("direct reports spend no inference on a preliminary draft", async () => {
  for (const mode of ["free", "personal", "custom"]) {
    const app = load();
    const report = await app.fn({ ...input, ai: { mode, generation: "auto" } });
    assert.equal(report.model, "test-model");
    assert.equal(report.confidence, 0.3);
    assert.equal(report.dialogue.length, 0);
    assert.equal(app.calls(), 1);
  }
});

test("quota failure yields an independent bibliometric prediction only in automatic free mode", async () => {
  const app = load("ready", new FreePoolError("quota"));
  const report = await app.fn({ ...input, ai: { mode: "free", generation: "auto" } });
  assert.equal(report.bibliometric, "fallback");
  assert.equal(report.failedAttempts[0].outcome, "quota");
  await assert.rejects(load("ready", new Error("refusal")).fn({ ...input, ai: { mode: "free", generation: "auto" } }), /refusal/);
  assert.equal(report.ai, undefined);
  assert.equal(report.novelty, undefined);
  assert.equal(report.confidence, undefined);
  assert.match(report.hypothesis, /2014.*Alpha.*Omega.*Beta/);
  assert.equal(report.readings.length, 2);
  assert.equal(app.calls(), 1);
  for (const ai of [
    { mode: "personal", generation: "auto" },
    { mode: "custom", generation: "auto" },
    { mode: "free", generation: "auto", freeModel: "ollama:local" },
    { mode: "free", generation: "direct" },
    { mode: "personal", generation: "dialogue" },
  ]) {
    const failed = load("ready", new FreePoolError("quota"));
    await assert.rejects(failed.fn({ ...input, ai }), /quota/);
    assert.equal(failed.calls(), 1);
  }
});

test("bibliometric mode rechecks evidence, cites each edge and supports repeated keyless use", async () => {
  const data = { ...input, apiKey: undefined, language: "en", ai: { mode: "free", generation: "bibliometric" } };
  const app = load();
  const first = await app.fn(data);
  const second = await app.fn(data);
  assert.equal(app.calls(), 0);
  assert.equal(first.bibliometric, "selected");
  assert.equal(first.hypothesis, second.hypothesis);
  assert.match(first.hypothesis, /co-indexing/);
  for (const reading of first.readings) {
    const record = assessment.arms[reading.arm - 1].articles.find(a => a.pmid === reading.pmid);
    assert.ok(record.abstract.includes(reading.excerpt));
    assert.ok(first.references.includes(record.pmid));
  }
  await assert.rejects(load("pending").fn(data));
});

test("normalizes numeric reading PMIDs while still rejecting blank prose", async () => {
  const readings = output.readings.map(r => ({ ...r, pmid: Number(r.pmid) }));
  const result = await load("ready", { ...output, readings }).fn(input);
  assert.equal(result.readings[0].pmid, "123456");
  await assert.rejects(load("ready", { ...output, mechanism: "  " }).fn(input), /mechanism/);
});

test("quote identifiers expand only under the matching PMID and arm", async () => {
  const readings = output.readings.map(r => ({ ...r, excerpt: "QUOTE_" + r.pmid + "_1" }));
  const app = load("ready", { ...output, readings });
  const report = await app.fn(input);
  assert.match(app.prompt(), /QUOTE_123456_1 = Evidence/);
  assert.equal(report.readings[0].excerpt, "Evidence ".repeat(16).trim());
  readings[0].excerpt = "QUOTE_123457_1";
  await assert.rejects(app.fn(input), /readings.0.excerpt/);
  readings[0].excerpt = "QUOTE_123456_4";
  await assert.rejects(app.fn(input), /readings.0.excerpt/);
});

test("post-cutoff findings require literal excerpts from the cited PMID", async () => {
  const finding = {kind:"precedent", pmid:"123456", excerpt:"Evidence Evidence", explanation:"The same idea is discussed."};
  const input = {...verificationInput, searchTerms:["Beta"]};
  const response = {findings:[finding], unanswered:["Does the effect generalize?"]};
  const result = await load("ready", response, laterArticles).verify(input);
  assert.equal(result.later.findings[0].pmid, "123456");
  assert.equal(result.later.unanswered[0], "Does the effect generalize?");
  for (const bad of [{ ...finding, pmid:"123999" }, { ...finding, excerpt:"Invented quotation" }]) {
    const rejected = await load("ready", {...response, findings:[bad]}, laterArticles).verify(input);
    assert.equal(rejected.later.status, "review_unavailable");
    assert.equal(rejected.later.findings.length, 0);
    assert.equal(rejected.articles.length, 2);
  }
});

test("post-cutoff requires both a source quote and an exact claim from the right target",async()=>{
 const finding={kind:"support",pmid:"123456",target:"prediction",direct:true,original:true,claim:"Test prediction",assertion:"Test prediction",excerpt:"Evidence Evidence",explanation:"Direct result."};
 const review=(change={},articles=laterArticles)=>load("ready",{findings:[{...finding,...change}],unanswered:[]},articles).verify({...verificationInput,searchTerms:["Beta"]});
 assert.equal((await review()).supporting_pmids[0],"123456");
 for(const change of [{target:"mechanism"},{original:false},{direct:false},{assertion:"Another prediction"}]){
 const r=await review(change);
 assert.equal(r.later.findings[0].kind,"indirect");assert.equal(r.supporting_pmids.length,0);
 }
 assert.equal((await review({},laterArticles.map(p=>({...p,publication_types:["Review"]})))).supporting_pmids.length,0);
 assert.equal((await review({kind:"null"})).contradicting_pmids.length,0);
});
