import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAgentSession } from "./AgentSessionProvider";
import { AiSettingsPanel } from "./AiSettingsPanel";
import { InvestigationPanel } from "./InvestigationPanel";
import { useLanguage } from "./LanguageProvider";
import { Button } from "./ui/button";
import { meshVocabulary, type MeshDescriptor } from "../lib/bundled-articles";
import { searchMesh } from "../lib/mesh-search";
import { archiveCatalog } from "../lib/archive-atlas";
import { auditedPeriods } from "../lib/decade-atlas";
import { discoverDecadePaths } from "../lib/investigation/decade-discovery.functions";
import { getAiConfiguration } from "../lib/hypothesis.functions";

function DescriptorInput({
  name,
  initial,
  vocabulary,
  onPick,
}: {
  name: string;
  initial: string;
  vocabulary: MeshDescriptor[] | undefined;
  onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState(initial);
  const [picked, setPicked] = useState(initial);
  const en = useLanguage().language === "en";
  const label = vocabulary?.find(([id]) => id === picked)?.[1];
  const hits =
    !picked && vocabulary && query.trim().length >= 2
      ? searchMesh(vocabulary, query).slice(0, 8)
      : [];
  return (
    <div className="relative">
      <label className="block text-sm font-medium" htmlFor={`decade-term-${name}`}>
        {name}
      </label>
      <input
        id={`decade-term-${name}`}
        className="mt-1 w-full rounded border bg-background p-2"
        placeholder={en ? "Descriptor, synonym or MeSH ID" : "Descritor, sinônimo ou ID MeSH"}
        value={label ?? query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPicked("");
          onPick("");
        }}
      />
      {hits.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-auto rounded border bg-card p-1">
          {hits.map(({ descriptor: [id, text], matchedTerm }) => (
            <li key={id}>
              <button
                type="button"
                className="w-full rounded px-2 py-1 text-left text-sm hover:bg-muted"
                onClick={() => {
                  setPicked(id);
                  setQuery(text);
                  onPick(id);
                }}
              >
                {text} <span className="text-muted-foreground">· {matchedTerm ?? id}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DecadeDiscoveryPanel({
  initial,
}: {
  initial: { from: number; a: string; c: string; b?: string; cutoff?: number };
}) {
  const { language } = useLanguage();
  const en = language === "en";
  const tr = (pt: string, eng: string) => (en ? eng : pt);
  const fmt = (n: number) => n.toLocaleString(en ? "en-US" : "pt-BR");
  const { ai, apiKey } = useAgentSession();
  const [start, setStart] = useState(
    initial.from === 0 ? 0 : (auditedPeriods.find((p) => p.start === initial.from)?.start ?? 0),
  );
  const [a, setA] = useState(initial.a);
  const [c, setC] = useState(initial.c);
  const [selected, select] = useState(initial.b ? [initial.a,...initial.b.split("|"),initial.c].join("|") : "");
  const [maxEdges,setMaxEdges] = useState(2);
  const [frontierOffset,setFrontierOffset] = useState(0);
  const vocab = useQuery({
    queryKey: ["mesh-vocabulary"],
    queryFn: meshVocabulary,
    staleTime: Infinity,
  });
  const cfg = useQuery({
    queryKey: ["ai-configuration"],
    queryFn: () => getAiConfiguration(),
    staleTime: 60000,
  });
  const ready =
    ai.mode === "free" ||
    Boolean(
      ai.model.trim() &&
      (ai.mode === "custom"
        ? cfg.data?.customEndpoints.includes(ai.baseUrl.replace(/\/+$/, ""))
        : apiKey),
    );
  const search = useMutation({ mutationFn: discoverDecadePaths });
  const result = search.data;
  useEffect(() => {
    if (/^D\d{6,9}$/.test(initial.a) && /^D\d{6,9}$/.test(initial.c) && initial.a !== initial.c)
      search.mutate({ data: { start, a: initial.a, c: initial.c, preferredBridge: initial.b && /^D\d{6,9}$/.test(initial.b) ? initial.b : undefined } });
  }, []);
  const bridge = result?.paths.find((b) => b.id === selected) ?? result?.paths[0];
  return (
    <div className="h-full overflow-auto">
      <main className="mx-auto max-w-4xl space-y-5 p-5">
        <header>
          <h2 className="text-xl font-semibold">
            {tr("Agentes de descoberta · PubMed", "Discovery agents · PubMed")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {tr(
              "Compara as vizinhanças completas dos dois descritores no período. A posição no mapa serve para navegação. As hipóteses consultam artigos do mesmo intervalo.",
              "Compare the full neighborhoods of two descriptors within the period. Map positions support navigation. The agents retrieve papers from the same interval.",
            )}
          </p>
        </header>
        <form
          className="space-y-4 rounded-xl border p-4"
          onSubmit={(event) => {
            event.preventDefault();
            select("");
            if (a && c && a !== c) search.mutate({ data: { start, a, c, maxEdges, frontierOffset } });
          }}
        >
          <label className="block text-sm font-medium">
            {tr("Período de publicação", "Publication period")}{" "}
            <select
              className="rounded border bg-background p-2"
              aria-label={tr("Período de publicação", "Publication period")}
              value={start}
              onChange={(event) => {
                setStart(Number(event.target.value));
                search.reset();
              }}
            >
              <option value={0}>
                {tr("Visão global", "Global overview")} · {archiveCatalog.start}–
                {archiveCatalog.end}
              </option>
              {auditedPeriods.map((p) => (
                <option key={p.start} value={p.start}>
                  {p.start}–{p.end}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            <DescriptorInput
              name="A"
              initial={initial.a}
              vocabulary={vocab.data?.descriptors}
              onPick={(id) => {
                setA(id);
                search.reset();
              }}
            />
            <DescriptorInput
              name="C"
              initial={initial.c}
              vocabulary={vocab.data?.descriptors}
              onPick={(id) => {
                setC(id);
                search.reset();
              }}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{tr("Comprimento máximo do caminho","Maximum path length")}
              <select className="mt-1 w-full rounded border bg-background p-2" value={maxEdges} onChange={e=>{setMaxEdges(Number(e.target.value));search.reset();}}>
                <option value={2}>A–B–C</option><option value={3}>A–B–D–C</option><option value={4}>A–B–E–D–C</option>
              </select>
            </label>
            {maxEdges>2 && <label className="text-sm">{tr("Explorar outra fronteira","Explore another frontier")}
              <select className="mt-1 w-full rounded border bg-background p-2" value={frontierOffset} onChange={e=>{setFrontierOffset(Number(e.target.value));search.reset();}}>
                {Array.from({length:12},(_,i)=><option key={i} value={i}>{i+1}</option>)}
              </select>
            </label>}
          </div>
          <p className="text-xs text-muted-foreground">{tr("A–B–C: todas as pontes elegíveis. Caminhos mais longos: expansão limitada por busca, com vizinhanças completas e sem usar o mapa visual.", "A–B–C: all eligible bridges. Longer paths: bounded expansion using complete neighborhoods, never the visual map.")}</p>
          <Button disabled={search.isPending || !vocab.data || !a || !c || a === c}>
            {search.isPending
              ? tr("Carregando vizinhanças…", "Loading neighborhoods…")
              : tr("Encontrar pontes", "Find bridges")}
          </Button>
          {(search.isError || vocab.isError) && (
            <p role="alert" className="text-sm text-destructive">
              {tr(
                "Falha ao consultar os dados. Tente novamente.",
                "Could not retrieve the data. Please try again.",
              )}
            </p>
          )}
        </form>
        {result && (
          <section className="space-y-3 rounded-xl border p-4">
            <h3 className="font-semibold">
              {result.from.label} ↔ {result.to.label}
            </h3>
            <p className="text-sm">
              {result.start}–{result.end} · {fmt(result.directCooccurrence)}{" "}
              {tr(
                "coocorrências diretas na edição auditada",
                "direct co-occurrences in the audited edition",
              )}
            </p>
            {result.directCooccurrence > 0 && (
              <p className="rounded border border-amber-500/50 px-3 py-2 text-sm">
                {tr(
                  "Já há coocorrência direta neste período. Este par pode ser investigado mecanisticamente, mas não é uma conexão inédita no recorte.",
                  "A direct co-occurrence already exists in this period. The pair may be investigated mechanistically but is not a novel connection in this interval.",
                )}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              {fmt(result.bridgeCount)}{" "}
              {tr(
                "descritores coocorrem com os dois extremos (mínimo de 2 por braço).",
                "descriptors are co-indexed with both endpoints (at least 2 per arm).",
              )}
            </p>
            <p className="text-sm">{fmt(result.pathCount)} {tr("caminhos encontrados; até 40 classificados.","paths found; up to 40 ranked.")} {result.maxEdges>2 && tr("Fronteiras expandidas: ","Expanded frontiers: ")+result.frontierCount}</p>
            <details className="rounded border p-3 text-sm">
              <summary className="cursor-pointer font-medium">{tr("Ablação estrutural: rede completa × limite de 160","Structural ablation: full network × 160-neighbor cap")}</summary>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div><strong>{fmt(result.ablation.full)}</strong><p>{tr("Pontes completas","Full bridges")}</p></div>
                <div><strong>{fmt(result.ablation.visual)}</strong><p>{tr("Pontes reduzidas","Reduced bridges")}</p></div>
                <div><strong>{fmt(result.ablation.lost)}</strong><p>{tr("Pontes perdidas","Lost bridges")}</p></div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{tr("Mesmo par, período e piso de 2 registros por braço; compara a interseção completa à interseção dos 160 vizinhos mais frequentes de cada extremo. Não mede validade científica nem qualidade do LLM.","Same pair, period and 2-record floor per arm; compare complete intersection with the 160 strongest neighbors at each endpoint. Does not measure scientific validity or LLM quality.")}</p>
            </details>
            {bridge && (
              <label className="block text-sm">
                {tr("Ponte a investigar", "Bridge to investigate")}{" "}
                <select
                  className="w-full rounded border bg-background p-2"
                  value={bridge.id}
                  onChange={(e) => select(e.target.value)}
                >
                  {result.paths.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nodes.map(n=>n.label).join(" → ")} · {b.supports.map(fmt).join(" / ")}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </section>
        )}
        {result && bridge && (
          <>
            <AiSettingsPanel configuration={cfg.data} />
            <InvestigationPanel
              a={result.from.label}
              c={result.to.label}
              cutoff={result.end}
              key={JSON.stringify([result.start, a, bridge.id, c, language])}
              language={language}
              ai={ai}
              apiKey={apiKey || undefined}
              ready={ready}
              plans={[]}
              decadePlan={{
                start: result.start === archiveCatalog.start && result.end === archiveCatalog.end ? 0 : result.start,
                revision: result.revision,
                path: bridge.nodes.map(n=>n.id),
              }}
            />
          </>
        )}
      </main>
    </div>
  );
}
