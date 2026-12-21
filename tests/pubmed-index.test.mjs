import test from "node:test";
import assert from "node:assert/strict";
import { pubmedTerm } from "../src/lib/pubmed-search.ts";
import { searchPubmedIndex } from "../src/lib/pubmed.server.ts";

test("date-filtered NLM queries retain user syntax and reject invalid ranges and page windows", () => {
  assert.equal(
    pubmedTerm({ term: " a OR b ", from: 2001, to: 2005, offset: 0 }),
    '(a OR b) AND ("2001"[dp] : "2005"[dp])',
  );
  assert.equal(pubmedTerm({ term: "123[uid]", offset: 0 }), "123[uid]");
  for (const patch of [{ offset: 1 }, { offset: 10000 }, { from: 2040, to: 2020 }, { term: " " }])
    assert.throws(() => pubmedTerm({ term: "x", offset: 0, ...patch }));
});

test("live index looks up titles for the search IDs only and paginates in relevance order", async (t) => {
  const ids = Array.from({ length: 20 }, (_, i) => String(301 + i));
  t.mock.method(globalThis, "fetch", async (raw) => {
    const url = new URL(raw);
    assert.equal(url.hostname, "eutils.ncbi.nlm.nih.gov");
    if (url.pathname.endsWith("esearch.fcgi")) {
      assert.equal(url.searchParams.get("term"), "a & b");
      return Response.json({ esearchresult: { count: "25000", idlist: ids } });
    }
    assert.equal(url.searchParams.get("id"), ids.join(","));
    return Response.json({
      result: {
        uids: ids,
        303: { uid: "303", title: "Second result", pubdate: "2025" },
        301: { uid: "301", title: "First result" },
        999: { uid: "999", title: "Unrequested" },
      },
    });
  });
  const page = await searchPubmedIndex({ term: "a & b", offset: 0 });
  assert.deepEqual(
    page.records.map((v) => v.pmid),
    ["301", "303"],
  );
  assert.equal(page.next, 20);
  assert.equal(page.total, 25000);
  assert.equal((await searchPubmedIndex({ term: "a & b", offset: 9980 })).next, null);
});

test("empty official search requires no second request; upstream faults remain visible", async (t) => {
  let count = 0;
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    count++;
    return Response.json({ esearchresult: { count: "0", idlist: [] } });
  });
  assert.deepEqual((await searchPubmedIndex({ term: "q", offset: 0 })).records, []);
  assert.equal(count, 1);
  fetch.mock.mockImplementation(async () => new Response("", { status: 400 }));
  await assert.rejects(searchPubmedIndex({ term: "q", offset: 0 }), /HTTP 400/);
  fetch.mock.mockImplementation(async () => Response.json({ esearchresult: { idlist: [] } }));
  await assert.rejects(searchPubmedIndex({ term: "q", offset: 0 }), /Invalid/);
});
test("detailed index associates official MeSH only with returned PMIDs", async (t) => {
  t.mock.method(globalThis, "fetch", async (raw) => {
    const url = new URL(raw);
    if (url.pathname.endsWith("esearch.fcgi")) {
      assert.equal(url.searchParams.get("sort"), "pub_date");
      return Response.json({ esearchresult: { count: "2", idlist: ["301", "302"] } });
    }
    if (url.pathname.endsWith("esummary.fcgi"))
      return Response.json({
        result: {
          uids: ["301", "302"],
          301: { uid: "301", title: "Article one" },
          302: { uid: "302", title: "Article two" },
        },
      });
    return new Response(
      '<PubmedArticleSet><PubmedArticle><PMID>301</PMID><MeshHeading><DescriptorName UI="D000001">Example MeSH</DescriptorName></MeshHeading></PubmedArticle><PubmedArticle><PMID>999</PMID><DescriptorName UI="D000002">Unrequested</DescriptorName></PubmedArticle></PubmedArticleSet>',
    );
  });
  const page = await searchPubmedIndex({
    term: "q",
    offset: 0,
    includeMesh: true,
    sort: "pub_date",
  });
  assert.deepEqual(page.records[0].mesh, [{ id: "D000001", label: "Example MeSH" }]);
  assert.equal(page.records[1].mesh, undefined);
});
