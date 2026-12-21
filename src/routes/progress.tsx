import { EngineProgressPage } from "@/components/EngineProgressPage";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import { Button } from "@/components/ui/button";
import { archiveCatalog } from "@/lib/archive-atlas";
import { auditedPeriods, decadeManifest, loadDecadeGraph } from "@/lib/decade-atlas";
import { neighborhoodManifest } from "@/lib/mesh-neighborhood";
import { discoverOpenPaths, validateTemporalPair } from "@/lib/investigation/decade-discovery.functions";
import { Database, FlaskConical, Download, Clock } from "lucide-react";

export const Route = createFileRoute("/progress")({
  head: () => ({ meta: [{ title: "Validação científica | AI Connection Discovery" }] }),
  validateSearch: (search: Record<string, unknown>) => ({ view: search["view"] === "engine" ? "engine" as const : undefined }),
  component: () => Route.useSearch().view === "engine" ? <EngineProgressPage /> : <ValidationPage />,
  ssr: false,
});
type TestRow = {
  group: "ranking" | "random" | "visual";
  a: string;
  b: string;
  c: string;
  aId: string;
  bId: string;
  cId: string;
  score: number;
  ab: number | null;
  bc: number | null;
  ac: number | null;
  future: number | null;
  status: "eligible" | "excluded" | "error";
};
type Experiment = {
  start: number;
  future: number;
  seed: number;
  k: number;
  revision: string;
  createdAt: string;
  rows: TestRow[];
  anchors: string[];
  fullCandidates: number;
  visualCandidates: number;
  falseNovel: number;
};
const periods = auditedPeriods.filter((p) => p.edges > 0);
function shuffle<T>(items: T[], seed: number) {
  const a = [...items];
  let s = seed >>> 0;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
function ValidationPage() {
  const en = useLanguage().language === "en",
    tr = (pt: string, eng: string) => (en ? eng : pt);
  const fmt = (n: number) => n.toLocaleString(en ? "en-US" : "pt-BR");
  const [start, setStart] = useState(1990);
  const [future, setFuture] = useState(2000);
  const [seed, setSeed] = useState(42);
  const [k, setK] = useState(5);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [experiment, setExperiment] = useState<Experiment | null>(null);
  const rows = experiment?.rows ?? [];
  const run = async () => {
    setRunning(true);
    setError("");
    setExperiment(null);
    try {
      const train = periods.find((p) => p.start === start)!;
      setProgress(tr("Carregando o grafo pré-teste…", "Loading pre-test graph…"));
      const graph = await loadDecadeGraph(train);
      const anchors=shuffle(graph.nodes.filter(n=>n.deg>0),seed).slice(0,3);
      const sampled:Awaited<ReturnType<typeof discoverOpenPaths>>[]=[];
      for(const [i,anchor] of anchors.entries()){
        setProgress(tr("Consultando a rede completa: semente ","Querying full network: seed ")+(i+1)+"/"+anchors.length);
        sampled.push(await discoverOpenPaths({data:{start,a:anchor.id,frontierOffset:Math.abs(seed)%12}}));
      }
      const dedup=(paths:typeof sampled[number]["paths"])=>{
        const seen=new Set<string>();
        return [...paths].sort((x,y)=>y.score-x.score||x.ids.join("|").localeCompare(y.ids.join("|"))).filter(p=>{
          const key=[p.ids[0],p.ids[2]].sort().join("|");if(seen.has(key))return false;seen.add(key);return true;
        });
      };
      const candidates=dedup(sampled.flatMap(r=>r.paths)), visual=dedup(sampled.flatMap(r=>r.visualPaths));
      const work=[
        ...candidates.slice(0,k).map(p=>({p,group:"ranking" as const})),
        ...shuffle(candidates.slice(k),seed).slice(0,k).map(p=>({p,group:"random" as const})),
        ...visual.slice(0,k).map(p=>({p,group:"visual" as const})),
      ];
      const byId=new Map(graph.nodes.map(n=>[n.id,n]));
      if (!work.length)
        throw Error(
          tr(
            "Nenhum candidato com ponte suficiente neste recorte.",
            "No candidates with sufficient bridge support in this period.",
          ),
        );
      const exp: Experiment = {
        start,
        future,
        seed,
        k,
        revision: archiveCatalog.revision,
        createdAt: new Date().toISOString(),
        rows: [], anchors:anchors.map(n=>n.id), fullCandidates:sampled.reduce((n,r)=>n+r.candidateCount,0), visualCandidates:sampled.reduce((n,r)=>n+r.visualCandidateCount,0), falseNovel:sampled.reduce((n,r)=>n+r.falseNovelCount,0),
      };
      setExperiment({ ...exp, rows: [] });
      for (const [i, { p, group }] of work.entries()) {
        setProgress(tr("Verificando par", "Checking pair") + " " + (i + 1) + "/" + work.length);
        const [a,b,c]=p.ids.map(id=>byId.get(id));
        if(!a||!b||!c)throw Error("Descriptor missing from audited period");
        const row: TestRow = {
          group,
          a: a.label,
          b: b.label,
          c: c.label,
          aId: a.id,
          bId: b.id,
          cId: c.id,
          score: p.score,
          ab: null,
          bc: null,
          ac: null,
          future: null,
          status: "error",
        };
        try {
          const checked = await validateTemporalPair({
            data: { start, future, a: a.id, b: b.id, c: c.id },
          });
          Object.assign(row, {
            ab: checked.ab,
            bc: checked.bc,
            ac: checked.ac,
            future: checked.future,
            status: checked.eligible ? "eligible" : "excluded",
          });
        } catch {
          /* report failure; never turn an unavailable result into a negative */
        }
        exp.rows.push(row);
        setExperiment({ ...exp, rows: [...exp.rows] });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : tr("Falha no teste.", "Test failed."));
    } finally {
      setRunning(false);
      setProgress("");
    }
  };
  const metrics = (group: TestRow["group"]) => {
    const selected = rows.filter((r) => r.group === group),
      valid = selected.filter((r) => r.status === "eligible");
    return {
      tested: selected.length,
      valid: valid.length,
      hits: valid.filter((r) => (r.future ?? 0) > 0).length,
      excluded: selected.filter((r) => r.status === "excluded").length,
      errors: selected.filter((r) => r.status === "error").length,
    };
  };
  const download = () => {
    if (!experiment) return;
    const data = {
      ...experiment,
      method:
        "Three deterministic seeds, two exact frontier rows per seed; ranking and random among complete-row candidates vs top-160 per-row ablation with same frontiers. Exact training and later-period MeSH pair counts; reduced false novelties are excluded. Bounded search, not exhaustive. Training is an interval, not cumulative history. Positive outcome is a later direct co-indexing, not causal confirmation. MeSH assignments use the 2026 baseline grouped by publication year; the study is retrospective and cannot claim historical availability of indexing.",
      metrics: { ranking: metrics("ranking"), random: metrics("random"), visual: metrics("visual") },
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "acd-temporal-validation.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const selectClass = "mt-1 block w-full rounded-md border border-input bg-background p-2 text-sm";
  return (
    <div className="h-full overflow-auto">
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <header>
          <h1 className="font-display text-2xl font-semibold">
            {tr("Validação científica", "Scientific validation")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr(
              "Experimentos temporais reproduzíveis para o artigo · edição auditada PubMed 2026.",
              "Reproducible temporal experiments for the paper · audited PubMed 2026 release.",
            )}
          </p>
        </header>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            [tr("Registros com ano", "Dated records"), fmt(archiveCatalog.articles)],
            [
              tr("Pares MeSH distintos", "Distinct MeSH pairs"),
              fmt(neighborhoodManifest.nonzeroPairs),
            ],
            [tr("Descritores MeSH", "MeSH descriptors"), fmt(decadeManifest.descriptorCount)],
          ].map(([name, value]) => (
            <div key={name} className="rounded-xl border bg-card p-4">
              <p className="text-sm text-muted-foreground">{name}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </div>
        <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <FlaskConical className="size-5 text-primary" />
            {tr("Teste de predição temporal A–B–C", "A–B–C temporal prediction test")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {tr(
              "O ranking é calculado apenas no recorte anterior. Cada candidato é verificado nas vizinhanças exatas: A–B e B–C com pelo menos 2 artigos e A–C ausente no treino. O teste identifica coindexações A–C no recorte posterior.",
              "Ranking uses only the earlier period. Exact neighborhoods verify at least 2 papers in A–B and B–C and no A–C edge in training. Testing detects later A–C co-indexing.",
            )}
          </p>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="text-sm">
              {tr("Recorte de treino", "Training period")}
              <select
                disabled={running}
                className={selectClass}
                value={start}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  setStart(value);
                  if (future <= value) setFuture(periods.find((p) => p.start > value)!.start);
                }}
              >
                {periods.slice(0, -1).map((p) => (
                  <option key={p.start} value={p.start}>
                    {p.start}–{p.end}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              {tr("Recorte de teste", "Test period")}
              <select
                disabled={running}
                className={selectClass}
                value={future}
                onChange={(e) => setFuture(Number(e.target.value))}
              >
                {periods
                  .filter((p) => p.start > start)
                  .map((p) => (
                    <option key={p.start} value={p.start}>
                      {p.start}–{p.end}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-sm">
              {tr("Candidatos por grupo", "Candidates per group")}
              <select
                disabled={running}
                className={selectClass}
                value={k}
                onChange={(e) => setK(Number(e.target.value))}
              >
                {[3, 5, 10, 20].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              {tr("Semente", "Seed")}
              <input
                disabled={running}
                type="number"
                className={selectClass}
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value) || 0)}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={running} onClick={() => void run()}>
              {running ? tr("Executando…", "Running…") : tr("Executar validação", "Run validation")}
            </Button>
            {experiment && !running && (
              <Button variant="outline" onClick={download}>
                <Download className="size-4" />
                {tr("Exportar resultados (JSON)", "Export results (JSON)")}
              </Button>
            )}
            {progress && (
              <span role="status" className="text-sm text-muted-foreground">
                {progress}
              </span>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {tr(
              "Comparação exploratória: mesmas três sementes e duas fronteiras por semente; ranking completo, amostra pseudoaleatória e ablação de 160 vizinhos por linha. Não equivale a um benchmark de todo o espaço de pares, nem testa novidade cumulativa anterior ao treino; coocorrência não demonstra causalidade. Os descritores são os da edição 2026, agrupados por ano de publicação; a disponibilidade histórica da indexação não é garantida.",
              "Exploratory comparison: the same three seeds and two frontiers per seed; full-row ranking, seeded random sample and 160-neighbor ablation. Not a full pair-space benchmark or a test of cumulative novelty before training; co-occurrence does not demonstrate causality. This retrospective uses the 2026 MeSH assignments grouped by publication year; historical indexing availability is not guaranteed.",
            )}
          </p>
        </section>
        {experiment && (
          <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <h2 className="font-semibold">
              {tr("Resultados do experimento", "Experiment results")}
            </h2>
            <p className="text-sm text-muted-foreground">{tr("Candidatos nas fronteiras completas","Full-frontier candidates")}: {fmt(experiment.fullCandidates)} · {tr("Reduzidos","Reduced")}: {fmt(experiment.visualCandidates)} · {tr("Falsas novidades na redução","False novelties in reduction")}: {fmt(experiment.falseNovel)}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {(["ranking", "random","visual"] as const).map((group) => {
                const m = metrics(group);
                return (
                  <div key={group} className="space-y-2 rounded-lg border p-4">
                    <p className="text-sm font-medium">
                      {group === "ranking"
                        ? tr("Ranking de pontes", "Bridge ranking")
                        : group==="visual" ? tr("Redução visual · 160","Visual reduction · 160") : tr("Amostra aleatória", "Random sample")}
                    </p>
                    <p className="text-3xl font-semibold tabular-nums">
                      {m.valid ? ((100 * m.hits) / m.valid).toFixed(1) + "%" : "—"}
                    </p>
                    <div className="h-2 rounded bg-secondary overflow-hidden">
                      <div
                        className="h-full bg-primary"
                        style={{ width: m.valid ? (100 * m.hits) / m.valid + "%" : "0%" }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {m.hits}/{m.valid}{" "}
                      {tr(
                        "arestas futuras entre pares elegíveis",
                        "future edges among eligible pairs",
                      )}{" "}
                      · {m.excluded} {tr("excluídos", "excluded")} · {m.errors}{" "}
                      {tr("falhas", "errors")}
                    </p>
                  </div>
                );
              })}
            </div>
            <div className="overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    {[
                      tr("Grupo", "Group"),
                      "A — B — C",
                      tr("Prioridade", "Priority"),
                      "A–B",
                      "B–C",
                      "A–C",
                      tr("Futuro", "Future"),
                      tr("Estado", "Status"),
                    ].map((h) => (
                      <th key={h} className="p-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-b">
                      <td className="p-2">
                        {r.group === "ranking"
                          ? tr("Ranking", "Ranking")
                          : r.group==="visual" ? tr("Visual","Visual") : tr("Aleatório", "Random")}
                      </td>
                      <td className="p-2">
                        <Link
                          className="text-primary hover:underline"
                          to="/hypotheses"
                          search={{
                            source: "decade",
                            a: r.aId,
                            b: r.bId,
                            c: r.cId,
                            from: experiment.start,
                            cutoff: periods.find((p) => p.start === experiment.start)?.end,
                          }}
                        >
                          {r.a} · {r.b} · {r.c}
                        </Link>
                      </td>
                      <td className="p-2 tabular-nums">{(r.score * 100).toFixed(2)}</td>
                      {[r.ab, r.bc, r.ac, r.future].map((n, j) => (
                        <td key={j} className="p-2 tabular-nums">
                          {n === null ? "—" : fmt(n)}
                        </td>
                      ))}
                      <td className="p-2">
                        {r.status === "eligible"
                          ? tr("Elegível", "Eligible")
                          : r.status === "excluded"
                            ? tr("Excluído", "Excluded")
                            : tr("Indisponível", "Unavailable")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              {tr(
                "Para comparar agentes com e sem grafo, abra um candidato e execute as condições Texto/Grafo com a mesma configuração de IA e exporte os logs de evidência.",
                "To compare agents with and without graph context, open a candidate, run Text/Graph conditions with identical AI settings and export evidence logs.",
              )}
            </p>
          </section>
        )}
        <footer className="flex flex-wrap items-center gap-2 break-all text-xs text-muted-foreground">
          <Database className="size-4" /> {tr("Revisão do corpus", "Corpus revision")}:{" "}
          {archiveCatalog.revision} <Clock className="size-4 ml-2" /> PubMed 2026 ·{" "}
          {archiveCatalog.baselineBatches}/{archiveCatalog.expectedBaselineBatches}
        </footer>
      </main>
    </div>
  );
}
