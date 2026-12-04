import test from "node:test";
import assert from "node:assert/strict";
import { efetch, decodeXmlText } from "../src/lib/pubmed.server.ts";
import { assessArms } from "../src/lib/evidence.ts";
test("PubMed preserves structured sections, publication types and Unicode entities", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1234</PMID><Article><ArticleTitle>A &amp; B &#945;</ArticleTitle><Journal><JournalIssue><PubDate><Year>2012</Year></PubDate></JournalIssue></Journal><Abstract><AbstractText Label="OBJECTIVE">Compare A &lt; B.</AbstractText><AbstractText Label="RESULTS">The &#x3B2; measure increased.</AbstractText></Abstract><PublicationTypeList><PublicationType UI="D016441">Retracted Publication</PublicationType></PublicationTypeList></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>',
      ),
  );
  const [a] = await efetch(["1234"]);
  assert.equal(a.title, "A & B α");
  assert.equal(
    a.abstract,
    "OBJECTIVE: Compare A < B.\nRESULTS: The β measure increased.".replace("\\n", "\n"),
  );
  assert.deepEqual(a.publication_types, ["Retracted Publication"]);
  assert.equal(decodeXmlText("&#1114112; &bogus;"), "&#1114112; &bogus;");
});
test("retracted records cannot satisfy the per-arm bibliographic floor", () => {
  const paper = (pmid, types = []) => ({
    pmid,
    year: 2010,
    title: "Study",
    abstract: "Evidence ".repeat(20),
    publication_types: types,
  });
  const arm = (articles) => ({
    from: "A",
    to: "B",
    articles,
    method: "MeSH",
    failed: false,
    error: null,
  });
  const result = assessArms(
    [arm([paper("1"), paper("2", ["Retracted Publication"])]), arm([paper("3"), paper("4")])],
    "now",
  );
  assert.equal(result.status, "pending");
});
