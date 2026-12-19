import test from "node:test";
import assert from "node:assert/strict";
import {
  BUDGET,
  MODES,
  makeGraph,
  ingestExtraction,
  eligible,
  investigate,
  mechanisms,
  rankActions,
  tensions,
  matchesTerm,
} from "../src/lib/investigation/core.ts";
import { frozenRetriever, runCases, blinded } from "../research/investigation/benchmark.mjs";
import { scoreRuns, caseEstimate } from "../research/investigation/score.mjs";

const term = (id, label) => ({ id, label, aliases: [] });
const A = term("A", "Alpha"),
  B = term("B", "Beta"),
  C = term("C", "Gamma"),
  D = term("D", "Delta");
const plans = [
  { nodes: [A, B, C], arms: [[], []] },
  { nodes: [A, B, D, C], arms: [[], [], []] },
];
const task = {
  a: A.label,
  c: C.label,
  cutoff: 2015,
  language: "en",
  plans,
  mode: "graph-adaptive",
};
const paper = (pmid, words, year = 2010) => ({
  pmid,
  year,
  title: words,
  abstract:
    words +
    " synthetic example. Observed a change under the documented conditions in the experimental data. No causal conclusion is established.",
  publication_types: ["Journal Article"],
});
const papers = [
  paper("1", "Alpha Beta"),
  paper("2", "Alpha Beta"),
  paper("3", "Beta Gamma"),
  paper("4", "Beta Gamma"),
  paper("5", "Beta Delta"),
  paper("6", "Beta Delta"),
  paper("7", "Delta Gamma"),
  paper("8", "Delta Gamma"),
  paper("9", "Alpha Beta", 2020),
  { ...paper("10", "Alpha Beta"), publication_types: ["Retracted Publication"] },
];
const graph = () => makeGraph(plans, task.a, task.c);
const receipt = (arm, pmids) => ({
  query: { terms: ["x", "y"], kind: "pair", arm },
  pmids,
  status: "ok",
  request: "fixture",
});
const claim = (g, arm, p, stance = "supports") => {
  const e = g.arms.find((e) => e.id === arm);
  return {
    pmid: p.pmid,
    excerpt: p.abstract.slice(0, 50),
    observation: "Synthetic observation",
    claim: {
      arm,
      from: e.a.id,
      to: e.b.id,
      relation: "increases",
      stance,
      species: "unknown",
      tissue: "unknown",
      condition: "unknown",
    },
  };
};
function mockModel(trace = []) {
  return async (stage, system, prompt) => {
    const d = JSON.parse(prompt);
    trace.push({ stage, d });
    let data;
    if (stage.includes("evidence")) {
      const observations = d.arms
        ? d.receipts.flatMap((r) =>
            r.query.arm
              ? r.pmids.slice(0, 1).map((id) =>
                  claim(
                    { arms: d.arms },
                    r.query.arm,
                    d.papers.find((p) => p.pmid === id),
                  ),
                )
              : [],
          )
        : d.papers
            .slice(0, 5)
            .map((p) => ({
              pmid: p.pmid,
              excerpt: p.abstract.slice(0, 50),
              observation: "Synthetic observation",
              claim: null,
            }));
      data = { observations, queries: [["Beta", "Gamma"], ["Delta"], ["Alpha", "Delta"]] };
    } else if (stage === "generate") {
      const m = d.mechanisms?.find(
        (m) =>
          m.bibliographicFloor && m.arms.every((arm) => d.graph.claims.some((c) => c.arm === arm)),
      );
      const notes = m
        ? m.arms.map((arm) => d.graph.claims.find((c) => c.arm === arm).note)
        : d.graph
          ? []
          : d.notes.slice(0, 1).map((n) => n.id);
      data = {
        candidates: notes.length
          ? [
              {
                mechanism: m?.id ?? "text",
                title: "Synthetic H",
                hypothesis: "A synthetic conditional association",
                alternative: "A null explanation",
                prediction: "Change versus comparator",
                comparator: "Matched comparison",
                outcome: "Measured difference",
                falsifier: "Absence of predicted difference",
                notes,
              },
            ]
          : [],
      };
    } else {
      data = {
        reviews: d.candidates.map((c) => ({
          candidate: c.id,
          verdict: "exploratory",
          critique: "Synthetic critique, not validated",
          conflictingNotes: [],
          nextTest: "Compare held-out outcome",
        })),
      };
    }
    return { data, model: "fixture", provider: "mock", attempts: 1 };
  };
}
const io = () => ({ retrieve: frozenRetriever(papers, task.cutoff), model: mockModel() });

test("future, undated, invalid and retracted papers never enter corpus", () => {
  assert.equal(eligible(papers[8], 2015), false);
  assert.equal(eligible(papers[9], 2015), false);
  assert.equal(eligible({ ...papers[0], year: null }, 2015), false);
  assert.equal(eligible({ ...papers[0], pmid: "abc" }, 2015), false);
  assert.equal(eligible({ ...papers[0], abstract: "short" }, 2015), false);
  assert.equal(eligible(papers[0], 2015), true);
});
test("shared arm is deduplicated and paths preserve competing topologies", () => {
  const g = graph();
  assert.equal(g.arms.length, 4);
  assert.equal(g.paths.length, 2);
  assert.equal(g.paths[0][0], g.paths[1][0]);
  assert.equal(mechanisms(g, []).length, 3);
});
test("unanchored and cyclic plans fail", () => {
  assert.throws(() => makeGraph([{ nodes: [A, B, D], arms: [[], []] }], task.a, task.c));
  assert.throws(() => makeGraph([{ nodes: [A, B, A, C], arms: [[], [], []] }], task.a, task.c));
});
test("exact excerpt and article-specific arm provenance enforced", () => {
  const g = graph(),
    receipts = [receipt("E1", ["1"])];
  const good = claim(g, "E1", papers[0]);
  const x = ingestExtraction(
    {
      observations: [
        good,
        { ...good, excerpt: "fabricated excerpt never reported" },
        { ...good, pmid: "3" },
        { ...good, claim: { ...good.claim, to: "D" } },
      ],
    },
    papers,
    g,
    [],
    receipts,
  );
  assert.equal(x.notes.length, 1);
  assert.equal(x.claims.length, 1);
  assert.equal(x.rejected, 3);
});
test("duplicate observations and claims do not multiply", () => {
  const g = graph(),
    good = claim(g, "E1", papers[0]);
  const x = ingestExtraction({ observations: [good, good] }, papers, g, [], [receipt("E1", ["1"])]);
  assert.equal(x.notes.length, 1);
  assert.equal(x.claims.length, 1);
});
test("unreported context becomes unknown", () => {
  const g = graph(),
    good = claim(g, "E1", papers[0]);
  good.claim.species = "unreported species";
  good.claim.condition = "documented conditions";
  const x = ingestExtraction({ observations: [good] }, papers, g, [], [receipt("E1", ["1"])]);
  assert.equal(x.claims[0].species, "unknown");
  assert.equal(x.claims[0].condition, "documented conditions");
});
test("shared unanswered relation ranks above isolated edges", () => {
  const g = graph(),
    rs = g.arms.map((e) => receipt(e.id, []));
  assert.equal(rankActions(g, rs)[0].query.arm, "E1");
});
test("bibliographic floor uses distinct per-arm documents and shared distinct floor", () => {
  const g = graph();
  assert.equal(
    mechanisms(g, [receipt("E1", ["1", "1"]), receipt("E2", ["2", "3"])])[0].bibliographicFloor,
    false,
  );
  assert.equal(
    mechanisms(g, [receipt("E1", ["1", "2"]), receipt("E2", ["1", "2"])])[0].bibliographicFloor,
    false,
  );
  assert.equal(
    mechanisms(g, [receipt("E1", ["1", "2"]), receipt("E2", ["2", "3"])])[0].bibliographicFloor,
    true,
  );
});
test("potential tensions retain unmatched context and distinct PMIDs", () => {
  const g = graph(),
    x = claim(g, "E1", papers[0]),
    y = claim(g, "E1", papers[1], "refutes");
  const extracted = ingestExtraction(
    { observations: [x, y] },
    papers,
    g,
    [],
    [receipt("E1", ["1", "2"])],
  );
  g.claims = extracted.claims;
  g.notes = extracted.notes;
  assert.equal(tensions(g).length, 1);
  assert.equal(tensions(g)[0].context, "different-or-unknown");
  assert.equal(matchesTerm(paper("11", "Only Alpha"), B), false);
});
test("one-sided graph search papers do not count for a bridge", async () => {
  const r = await investigate(task, {
    ...io(),
    retrieve: async () => ({
      papers: [paper("11", "Only Alpha"), paper("12", "Only Alpha")],
      request: "fixture",
    }),
  });
  assert(r.receipts.filter((r) => r.query.arm).every((r) => r.pmids.length === 0));
  assert.equal(r.candidates.length, 0);
});
test("frozen BM25 excludes future and retracted records", async () => {
  const x = await frozenRetriever(papers, 2015)(
    { terms: ["Alpha", "Beta"], kind: "pair" },
    2015,
    5,
  );
  assert.deepEqual(
    x.papers.map((p) => p.pmid),
    ["1", "2"],
  );
});
for (const mode of MODES)
  test("end-to-end mocked " + mode, async () => {
    const trace = [],
      r = await investigate(
        { ...task, mode },
        { retrieve: frozenRetriever(papers, 2015), model: mockModel(trace) },
      );
    assert.equal(r.receipts.length, BUDGET.initial + BUDGET.followup);
    assert.equal(r.trace.length, BUDGET.maxModelCalls);
    assert(r.papers.every((p) => p.year <= 2015 && p.pmid !== "10"));
    assert.equal(r.planning.length, 2);
    assert(r.candidates.length > 0);
    assert.equal(r.reviews.length, r.candidates.length);
    if (mode.startsWith("text")) {
      assert.equal(r.graph, null);
      assert(trace.every((x) => !("arms" in x.d) && !("graph" in x.d) && !("mechanisms" in x.d)));
    } else {
      assert(r.graph.claims.length > 0);
      assert(r.mechanisms.some((m) => m.bibliographicFloor));
    }
  });
test("outage recorded separately instead of negative evidence", async () => {
  const r = await investigate(task, {
    ...io(),
    retrieve: async () => {
      throw new Error("unavailable");
    },
  });
  assert(r.receipts.every((x) => x.status === "error"));
  assert.equal(r.candidates.length, 0);
  assert(r.warnings.some((w) => w.includes("not evidence of absence")));
});
test("bad synthesis reference is rejected even when other payload is valid", async () => {
  const model = mockModel();
  const r = await investigate(task, {
    ...io(),
    model: async (...args) => {
      const out = await model(...args);
      if (args[0] === "generate" && out.data.candidates[0]) out.data.candidates[0].notes = ["N999"];
      return out;
    },
  });
  assert.equal(r.candidates.length, 0);
  assert(r.warnings.some((w) => w.includes("rejected")));
});
test("unreviewed hypotheses withheld", async () => {
  const model = mockModel();
  const r = await investigate(task, {
    ...io(),
    model: async (...a) =>
      a[0] === "falsify"
        ? { data: { reviews: [] }, model: "fixture", provider: "mock", attempts: 1 }
        : model(...a),
  });
  assert.equal(r.candidates.length, 0);
  assert(r.warnings.some((w) => w.includes("withheld")));
});
test("adaptive extraction incorporates each follow-up receipt before next decision", async () => {
  const trace = [];
  await investigate(task, { retrieve: frozenRetriever(papers, 2015), model: mockModel(trace) });
  assert.equal(trace[0].d.receipts.length, 4);
  assert.equal(trace[1].d.receipts.length, 5);
  assert.equal(trace[2].d.receipts.length, 6);
});
test("benchmark creates four blinded conditions, scores paired human utility", async () => {
  const runs = await runCases(
    {
      revision: "synthetic",
      cases: [{ ...task, id: "toy", planRevision: "toy-precutoff", papers }],
    },
    () => mockModel(),
    42,
  );
  assert.equal(runs.length, 4);
  assert(runs.every((r) => r.result));
  const { items, key } = blinded(runs, 42);
  assert(items.length > 0);
  assert(items.every((x) => !("mode" in x) && !("mechanism" in x)));
  const ratings = items.flatMap((i) =>
    ["one", "two"].map((reviewer) => ({
      ...i,
      reviewer,
      novelty: 4,
      grounding: 4,
      testability: 4,
      interestingness: 4,
      duplicate: false,
    })),
  );
  const summary = scoreRuns(runs, key, ratings);
  assert.equal(summary.completePairedUnits, 1);
  assert.equal(summary.interaction, 0);
  assert.throws(() => scoreRuns(runs, key, ratings.slice(1)));
  const altered = structuredClone(runs);
  altered[0].result.trace[0].model = "different";
  assert.equal(scoreRuns(altered, key, ratings).completePairedUnits, 0);
});

test("resampling treats repeated seeds as one question", () => {
  const cells = ["a", "a", "b"].map((id, seed) => ({ unit: JSON.stringify([id, seed]) }));
  assert.deepEqual(caseEstimate(cells, [0, 0, 1]), {
    cases: 2, estimate: 0.5, percentile95: [0, 1],
  });
  assert.equal(caseEstimate(cells.slice(0, 2), [1, 0]).percentile95, null);
  assert.throws(() => scoreRuns([], [{code:"x"}, {code:"x"}], []), /Ambiguous/);
});
