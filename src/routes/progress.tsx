import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import { CheckCircle2, Database, HardDrive, Network, Search, Clock, AlertCircle, ExternalLink } from "lucide-react";
import status from "@/lib/research-progress.json";
import { archiveAudit, archiveCatalog } from "@/lib/archive-atlas";
import overviewAudit from "@/lib/mesh-overview.audit.json";
import { decadeManifest } from "@/lib/decade-atlas";
import { neighborhoodManifest } from "@/lib/mesh-neighborhood";

export const Route = createFileRoute("/progress")({
  head: () => ({ meta: [{ title: "Progresso da pesquisa | AI Connection Discovery" }] }),
  component: ProgressPage,
});

type PackagedCorpus = { n_articles: number; corpus_years?: number[] };
const repo = "https://github.com/QueirozzMath/AI-Connection-Discovery/blob/research/pubmed-scale-5m/research/";

function ProgressPage() {
  const { language } = useLanguage();
  const en = language === "en";
  const tr = (pt: string, english: string) => en ? english : pt;
  const fmt = (n: number, decimals = 0) => n.toLocaleString(en ? "en-US" : "pt-BR", { maximumFractionDigits: decimals });
  const gib = (n: number) => fmt(n / 1024 ** 3, 2) + " GiB";
  const [packaged, setPackaged] = useState<PackagedCorpus | null>(null);
  const [packageUnavailable, setPackageUnavailable] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/data/index.json", { signal: abort.signal })
      .then(r => { if (!r.ok) throw Error("index unavailable"); return r.json(); })
      .then(d => { if (!Number.isSafeInteger(d.n_articles)) throw Error("invalid count"); setPackaged(d); })
      .catch(() => { if (!abort.signal.aborted) setPackageUnavailable(true); });
    return () => abort.abort();
  }, []);
  const records = archiveAudit ? archiveCatalog.records ?? archiveCatalog.articles : status.records;
  const firstYear = archiveAudit ? archiveCatalog.start : status.firstYear;
  const lastYear = archiveAudit ? archiveCatalog.end : status.lastYear;
  const batches = archiveAudit ? archiveCatalog.baselineBatches ?? 0 : status.baselineBatches;
  const expected = archiveAudit ? archiveCatalog.expectedBaselineBatches ?? status.baselineExpected : status.baselineExpected;
  const pct = 100 * batches / expected;
  const baselineComplete = archiveAudit ? archiveCatalog.baselineComplete === true : status.baselineComplete;
  const revision = archiveAudit ? archiveCatalog.revision : status.revision;
  const metrics = archiveAudit ? [
    { label: tr("PMIDs que passaram pela triagem de resumo", "PMIDs that passed abstract screening"), value: fmt(archiveCatalog.evidenceArticles ?? 0), Icon: Search },
    { label: tr("Vínculos artigo–MeSH", "Article–MeSH links"), value: fmt(archiveAudit.meshAssociations), Icon: Network },
    { label: tr("Projeção local compacta", "Compact local projection"), value: gib(archiveAudit.projectionBytes), Icon: HardDrive },
    { label: tr("Dados publicados no site", "Data packaged with the site"), value: fmt((archiveAudit.publishedBytes + overviewAudit.bytes + overviewAudit.layoutBytes + neighborhoodManifest.shardBytes + decadeManifest.periods.reduce((total, period) => total + period.bytes, 0)) / 1024 ** 2, 2) + " MiB", Icon: Database },
  ] : [
    { label: tr("Registros únicos", "Unique records"), value: fmt(status.records), Icon: Database },
    { label: tr("Resumos indexados", "Indexed abstracts"), value: fmt(status.eligible), Icon: Search },
    { label: tr("Vínculos artigo–MeSH", "Article–MeSH links"), value: fmt(status.meshAssociations), Icon: Network },
    { label: tr("Armazenamento total", "Total storage"), value: gib(status.diskBytes), Icon: HardDrive }
  ];
  const tasks = [
    [tr("Motor DuckDB + Parquet", "DuckDB + Parquet engine"), true],
    [tr("Índices lexical, semântico e híbrido", "Lexical, semantic and hybrid indices"), true],
    [tr("1 milhão de registros", "1 million records"), true],
    [tr("5 milhões de registros · auditoria", "5 million records · audit"), true],
    [tr("Mapa agregado do corpus histórico", "Aggregated historical corpus map"), true],
    [tr("50% dos lotes oficiais no atlas", "50% of official batches in the atlas"), pct >= 50],
    [tr("Edição anual completa no atlas", "Complete annual baseline in the atlas"), baselineComplete],
    [tr("Atualizações diárias oficiais", "Official daily updates"), false],
    [tr("Avaliação científica controlada e revisão humana", "Controlled scientific evaluation and human review"), false],
    [tr("Backend ampliado acessível publicamente", "Publicly accessible expanded backend"), false],
  ] as const;
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">AI Connection Discovery · ICML 2027</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">{tr("Progresso da pesquisa", "Research progress")}</h1>
          <p className="mt-2 max-w-3xl text-muted-foreground">{tr("Acompanhamento da expansão do PubMed, da integridade do motor e das próximas etapas experimentais.", "Tracking PubMed expansion, engine integrity, and the upcoming experimental milestones.")}</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-2 text-sm"><Clock className="size-4" />{tr("Snapshot auditado", "Audited snapshot")} · {archiveAudit?.asOf ?? status.asOf}</span>
      </header>
      <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap gap-4 justify-between items-start">
          <div><p className="text-sm text-muted-foreground">{archiveAudit ? tr("Atlas MeSH · Edição anual PubMed", "MeSH atlas · PubMed annual edition") + (archiveCatalog.edition ? ` ${archiveCatalog.edition}` : "") : tr("Corpus de pesquisa · executor Linux", "Research corpus · Linux executor")}</p><h2 className="mt-1 font-display text-4xl font-semibold tabular-nums">{fmt(records)}</h2><p className="mt-1 text-sm">{tr("PMIDs únicos", "Unique PMIDs")} · {firstYear}–{lastYear}</p></div>
          <span className="flex items-center gap-2 rounded-full border border-emerald-600/40 px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="size-4" />{tr("Auditoria aprovada", "Audit passed")}</span>
        </div>
        <div className="mt-5 flex justify-between gap-3 text-sm"><span>{tr("Lotes oficiais ingeridos", "Official batches ingested")}</span><strong className="tabular-nums">{fmt(batches)} / {fmt(expected)} · {fmt(pct, 1)}%</strong></div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label={tr("Lotes da baseline", "Baseline batches")} aria-valuemin={0} aria-valuemax={expected} aria-valuenow={batches}><div className="h-full rounded-full bg-primary" style={{width: pct+"%"}} /></div>
        <p className="mt-3 text-sm text-muted-foreground">{tr("Cobertura medida em lotes da edição anual. Atualizações diárias ficam fora deste recorte.", "Coverage is measured in annual-edition batches. Daily updates are outside this snapshot.")}</p>
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {metrics.map(({label,value,Icon}) => <div key={label} className="min-w-0 rounded-lg border border-border bg-background/30 p-3 sm:p-4"><Icon className="mb-3 size-5 text-muted-foreground" /><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 break-words text-lg sm:text-2xl font-semibold tabular-nums">{value}</p></div>)}
        </div>
        {archiveAudit && <p className="mt-4 text-sm text-muted-foreground">
          {tr(
            "Durante a ingestão, cada PMID com ano válido, resumo normalizado de pelo menos 80 caracteres e sem sinal de retratação recebeu uma marca de elegibilidade. A projeção compacta conserva essa marca. Os agentes consultam títulos e resumos sob demanda e buscam trechos do texto integral no PubMed Central.",
            "During ingestion, each PMID with a valid year, a normalized abstract of at least 80 characters, and no detected retraction flag was marked eligible. The compact projection retains that flag. Agents retrieve titles and abstracts on demand and seek full-text passages from PubMed Central."
          )}
        </p>}
        {archiveAudit && <p className="mt-2 text-sm text-muted-foreground">
          {tr("Índice externo de coocorrências exatas por década · ", "External index of exact decade co-occurrences · ")}
          {fmt(decadeManifest.periods.reduce((total, period) => total + period.rowBytes, 0) / 1024 ** 2, 1)} MiB
        </p>}
      </section>
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold flex items-center gap-2"><AlertCircle className="size-5 text-muted-foreground" />{tr("Corpus do site versus corpus de pesquisa", "Site corpus vs. research corpus")}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-border p-4">
            <p className="text-sm text-muted-foreground">{tr("Amostra incluída nesta publicação", "Sample packaged in this publication")}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{packaged ? fmt(packaged.n_articles) : packageUnavailable ? "—" : tr("Carregando…", "Loading…")}</p>
            {packaged?.corpus_years && <p className="text-sm text-muted-foreground">{packaged.corpus_years.join("–")}</p>}
          </div>
          <div className="rounded-lg border border-border p-4">
            <p className="text-sm text-muted-foreground">{tr("Motor de busca local auditado", "Audited local search engine")}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{fmt(status.records)}</p>
            <p className="text-sm text-muted-foreground">{tr("Índices BM25, LSA e híbrido", "BM25, LSA, and hybrid indices")}</p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{tr("O Mapa oferece o atlas agregado e o modo PubMed ao vivo. O atlas usa MeSH e inclui exemplos de PMIDs. A busca textual local tem a cobertura auditada acima. Os agentes também podem consultar o PubMed ao vivo.", "The Map offers the aggregated atlas and live PubMed exploration. The atlas uses MeSH and includes example PMIDs. Local text search has the audited coverage above. Agents can also query live PubMed.")}</p>
      </section>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">{tr("Desempenho operacional", "Operational performance")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{tr("Corpus auditado de 5,01 milhões · executor Linux", "Audited 5.01-million corpus · Linux executor")}</p>
          <dl className="mt-4 divide-y divide-border text-sm">
            {[["BM25", status.queries.lexical.medianSeconds],["LSA",status.queries.semantic.medianSeconds],[tr("Híbrida","Hybrid"),status.queries.hybrid.medianSeconds],[tr("Grafo do teste (1.200 nós)", "Benchmark graph (1,200 nodes)"),status.graph.seconds]].map(([label,s]) => <div key={label} className="flex items-center justify-between gap-3 py-3"><dt>{label}</dt><dd className="font-mono tabular-nums">{fmt(Number(s),2)} s</dd></div>)}
            <div className="flex justify-between gap-3 py-3"><dt>{tr("Pico de RAM do indexador", "Indexer peak RAM")}</dt><dd className="font-mono">{fmt(status.indexPeakRssMiB/1024,2)} GiB</dd></div>
          </dl>
          <p className="mt-2 text-sm text-muted-foreground">{tr("Medições de infraestrutura, não evidência de novidade científica. Não foram medidas no MacBook.", "Infrastructure measurements, not evidence of scientific novelty. Not measured on the MacBook.")}</p>
        </section>
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">{tr("Cobertura da edição anual", "Annual baseline coverage")}</h2>
          {baselineComplete && <p className="mt-2 text-sm text-emerald-600 dark:text-emerald-400">
            {tr("Todos os lotes da edição anual foram verificados.", "All annual baseline batches have been verified.")}
          </p>}
          <dl className="mt-4 divide-y divide-border text-sm">
            {!baselineComplete && <div className="flex justify-between gap-3 py-3"><dt>{tr("Próximo lote", "Next batch")}</dt><dd className="font-mono">{fmt(batches + 1)}</dd></div>}
            <div className="flex justify-between gap-3 py-3"><dt>{tr("Lotes restantes", "Remaining batches")}</dt><dd className="font-mono">{fmt(expected - batches)}</dd></div>
          </dl>
          {archiveAudit && <a className="text-sm text-primary underline underline-offset-4" href="/?dataset=archive">{tr("Explorar o atlas", "Explore the atlas")}</a>}
        </section>
      </div>
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">{tr("Planejamento", "Roadmap")}</h2>
        <ul className="mt-3 grid gap-1 sm:grid-cols-2">
          {tasks.map(([name,done]) => <li key={name} className="flex items-center gap-3 border-b border-border py-3 text-sm">{done ? <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" /> : <span className="size-5 shrink-0 rounded-full border border-muted-foreground/50" />}<span className="flex-1">{name}</span><span className="text-xs text-muted-foreground">{done ? tr("Validado","Validated") : tr("Pendente","Pending")}</span></li>)}
        </ul>
      </section>
      <footer className="space-y-3 pb-5 text-sm text-muted-foreground">
        <p>{tr("Revisão auditada", "Audited revision")}: <code className="break-all">{revision}</code></p>
        <div className="flex flex-wrap gap-4">
          {[[tr("Relatório de auditoria","Audit report"),"knowledge-engine/five-million-validation-notes.md"],[tr("Auditoria do atlas","Atlas audit"), archiveAudit
            ? (baselineComplete ? "knowledge-engine/atlas-2026-100-percent.json" : "knowledge-engine/atlas-2026-50-percent.json")
            : "knowledge-engine/ten-million-capacity-2026-12-18.json"],[tr("Plano de pesquisa","Research roadmap"),"ROADMAP.md"]].map(([label,path]) => <a key={path} className="inline-flex items-center gap-1 text-primary underline underline-offset-4" href={repo+path} target="_blank" rel="noreferrer">{label}<ExternalLink className="size-3.5" /></a>)}
        </div>
      </footer>
    </main>
  );
}
