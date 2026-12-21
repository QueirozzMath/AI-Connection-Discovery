import { test } from "node:test";
import assert from "node:assert/strict";
import { liveGraph } from "../src/lib/live-graph.server.ts";

test("whole-index totals, cutoff, two-sided bridge, private fields and bounded reuse", async (t) => {
  const previous = global.fetch;
  t.after(() => {
    global.fetch = previous;
  });
  let calls = 0;
  global.fetch = async (url) => {
    const q = new URL(url);
    calls++;
    if (q.pathname.endsWith("esearch.fcgi")) {
      const n = Number(q.searchParams.get("retmax"));
      const ids = n
        ? q.searchParams.get("term").startsWith('"Alpha"')
          ? ["1", "2", "5"]
          : ["3", "4"]
        : [];
      return Response.json({
        esearchresult: { count: "12345", idlist: ids, querytranslation: "x" },
      });
    }
    const xml = [1, 2, 3, 4, 5]
      .map(
        (id) =>
          "<PubmedArticle><PMID>" +
          id +
          "</PMID><PubDate><Year>" +
          (id === 5 ? 2025 : 2001) +
          "</Year></PubDate><Abstract><AbstractText>" +
          "a".repeat(100) +
          '</AbstractText></Abstract><DescriptorName UI="D000001">Beta</DescriptorName><DescriptorName UI="D00000' +
          (id < 3 ? 2 : 3) +
          '">' +
          (id < 3 || id === 5 ? "Alpha" : "Gamma") +
          "</DescriptorName></PubmedArticle>",
      )
      .join("");
    return new Response(xml);
  };
  const input = { a: "Alpha", b: "", c: "Gamma", cutoff: 2020 };
  const data = await liveGraph(input);
  assert.equal(data.left.total, 12345);
  assert.equal(data.evidence.length, 4);
  assert.deepEqual(data.plans[0].arms, [
    ["1", "2"],
    ["3", "4"],
  ]);
  assert.ok(!("abstract" in data.evidence[0]));
  await liveGraph(input);
  assert.equal(calls, 4);
});
