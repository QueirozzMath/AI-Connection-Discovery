import type { HypothesisResult, VerificationResult } from "./hypothesis.functions";
import { evidenceSourceLabel, type EvidenceSource } from "./pmc-evidence.ts";
export type PdfBlock = { title?: string; text: string; url?: string };
export function reportPdfBlocks(result: HypothesisResult, check?: VerificationResult): PdfBlock[] {
  const en = result.language === "en",
    blocks: PdfBlock[] = [];
  const add = (title: string, text: string | undefined) => {
    if (text?.trim()) blocks.push({ title, text });
  };
  const sourceSuffix = (pmid: string, sources?: EvidenceSource[]) => {
    const source = sources?.find((entry) => entry.pmid === pmid);
    return source ? "\n" + evidenceSourceLabel(source, en) : "";
  };
  add(en ? "Scientific hypothesis" : "Hipótese científica", result.title);
  blocks.push({
    text: result.pair.join(" → ") + " · " + result.cutoff_year + " · " + result.model,
  });
  blocks.push({
    text: result.bibliometric
      ? en
        ? "Bibliometric prediction based on abstracts. No AI assessment."
        : "Previsão bibliométrica baseada em resumos. Sem parecer de IA."
      : en
        ? "Exploratory assessment. Agent confidence and novelty estimates require independent review."
        : "Parecer exploratório. Confiança e novidade estimadas pelo agente exigem revisão independente.",
  });
  for (const [pt, english, key] of [
    ["Hipótese central", "Central hypothesis", "hypothesis"],
    ["Mecanismo proposto", "Proposed mechanism", "mechanism"],
    ["Contribuição científica", "Scientific contribution", "innovation_value"],
    ["Evidências documentadas", "Documented evidence", "documented_evidence"],
    ["Construção da conexão", "Connection rationale", "bridge_reasoning"],
    ["Extrapolações e pressupostos", "Extrapolations and assumptions", "extrapolations"],
    ["Consistência das evidências", "Evidence consistency", "context_compatibility"],
    [
      "Contradições e explicações alternativas",
      "Contradictions and alternative explanations",
      "contradictions",
    ],
    ["Limitações", "Limitations", "evidence_limitations"],
    ["Parecer cético", "Skeptical review", "skeptic_critique"],
    ["Previsões testáveis", "Testable predictions", "testable_prediction"],
    ["Validação proposta", "Proposed validation", "experiment"],
    ["Critérios de refutação", "Falsification criteria", "falsification"],
    ["Aplicações potenciais", "Potential applications", "potential_applications"],
    ["Próximos passos", "Next steps", "next_steps"],
    ["Plano NeuriCo", "NeuriCo plan", "research_plan"],
  ] as const)
    add(en ? english : pt, result[key]);
  for (const r of result.readings ?? [])
    add(
      (en ? "Reading for link " : "Leitura da ligação ") + r.arm + " · PMID " + r.pmid,
      r.excerpt + "\n\n" + r.observation + "\n\n" + r.limitation,
    );
  for (const arm of result.evidence_assessment.arms) {
    if (arm.queries?.length)
      add(
        (en ? "Search provenance" : "Proveniência da busca") + " · " + arm.from + " → " + arm.to,
        arm.queries.join("\n") + "\n" + result.evidence_assessment.checkedAt,
      );
  }
  const articles = new Map(
    result.evidence_assessment.arms.flatMap((a) => a.articles).map((a) => [a.pmid, a]),
  );
  for (const a of articles.values())
    blocks.push({
      title: "PMID " + a.pmid,
      text:
        (a.year ?? "") +
        " · " +
        a.title +
        ("publication_types" in a && Array.isArray(a.publication_types)
          ? "\n" + a.publication_types.join(" · ")
          : "") +
        sourceSuffix(a.pmid, result.evidence_sources),
      url: `https://pubmed.ncbi.nlm.nih.gov/${a.pmid}/`,
    });
  if (check?.later) {
    const later = check.later;
    add(
      en ? "Post-cutoff search" : "Busca pós-corte",
      `${later.cutoff} → ${later.through} · ${later.status} · ${check.n_articles} PubMed`,
    );
    const labels = {
      null: en ? "Null finding" : "Resultado nulo",
      indirect: en ? "Indirect evidence" : "Evidência indireta",
      precedent: en ? "Precedent" : "Precedência",
      support: en ? "Support" : "Apoio",
      contradiction: en ? "Contradiction" : "Contradição",
    };
    for (const finding of later.findings)
      blocks.push({
        title: labels[finding.kind] + " · PMID " + finding.pmid,
        text: [
          finding.assertion,
          finding.excerpt,
          finding.explanation,
          finding.crossCheck && "NLI · " + finding.crossCheck,
        ]
          .filter(Boolean)
          .join("\n"),
        url: "https://pubmed.ncbi.nlm.nih.gov/" + finding.pmid,
      });
    add(en ? "Unanswered questions" : "Questões em aberto", later.unanswered.join("\n"));
    add(
      en ? "PubMed queries" : "Consultas PubMed",
      later.queries.map((q) => q.query + " · " + (q.retrieved ?? "—")).join("\n"),
    );
  } else if (check) {
    add(
      en ? "Later literature assessment" : "Veredito na literatura posterior",
      check.verdict + "\n" + check.rationale,
    );
    for (const a of check.articles)
      blocks.push({
        title: "PMID " + a.pmid,
        text:
          (a.year ?? "") +
          " · " +
          a.title +
          ("publication_types" in a && Array.isArray(a.publication_types)
            ? "\n" + a.publication_types.join(" · ")
            : "") +
          sourceSuffix(a.pmid, check.evidence_sources),
        url: `https://pubmed.ncbi.nlm.nih.gov/${a.pmid}/`,
      });
  }
  if (result.neurico_report)
    add(en ? "Imported NeuriCo report" : "Relatório NeuriCo importado", result.neurico_report.text);
  return blocks;
}
export async function buildReportPdf(blocks: PdfBlock[], font: string) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
  doc.addFileToVFS("DejaVuSans.ttf", font);
  doc.addFont("DejaVuSans.ttf", "Report", "normal");
  doc.setFont("Report");
  doc.setProperties({
    title: blocks[0]?.text ?? "Scientific report",
    author: "AI Connection Discovery",
  });
  const margin = 19,
    width = 172,
    bottom = 277;
  let y = 23;
  const page = () => {
    doc.addPage();
    y = 23;
  };
  for (const block of blocks) {
    if (block.title) {
      if (y > bottom - 20) page();
      doc.setFontSize(12);
      doc.setTextColor(20, 63, 75);
      for (const line of doc.splitTextToSize(block.title, width)) {
        if (y > bottom) page();
        doc.text(line, margin, y);
        y += 6;
      }
      y += 2;
    }
    doc.setFontSize(10);
    doc.setTextColor(30, 40, 48);
    const text = block.text.replace(/\r/g, "").replace(/\t/g, "    ");
    for (const paragraph of text.split("\n")) {
      for (const line of doc.splitTextToSize(paragraph || " ", width)) {
        if (y > bottom) page();
        doc.text(line, margin, y);
        if (block.url) doc.link(margin, y - 4, width, 5, { url: block.url });
        y += 5;
      }
      y += 1;
    }
    y += 4;
  }
  const count = doc.getNumberOfPages();
  for (let i = 1; i <= count; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(90);
    doc.text("AI Connection Discovery", margin, 288);
    doc.text(i + " / " + count, 191, 288, { align: "right" });
  }
  return doc;
}
export async function downloadReportPdf(result: HypothesisResult, check?: VerificationResult) {
  const response = await fetch("/fonts/DejaVuSans.ttf");
  if (!response.ok) throw Error("PDF font unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const doc = await buildReportPdf(reportPdfBlocks(result, check), btoa(binary));
  doc.save("AI-Connection-Discovery-" + result.cutoff_year + ".pdf");
}
