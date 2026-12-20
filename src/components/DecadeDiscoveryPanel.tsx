import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAgentSession } from "./AgentSessionProvider";
import { AiSettingsPanel } from "./AiSettingsPanel";
import { InvestigationPanel } from "./InvestigationPanel";
import { useLanguage } from "./LanguageProvider";
import { Button } from "./ui/button";
import { meshVocabulary, type MeshDescriptor } from "../lib/bundled-articles";
import { searchMesh } from "../lib/mesh-search";
import { decadeManifest } from "../lib/decade-atlas";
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
  initial: { from: number; a: string; c: string };
}) {
  const { language } = useLanguage();
  const en = language === "en";
  const tr = (pt: string, eng: string) => (en ? eng : pt);
  const fmt = (n: number) => n.toLocaleString(en ? "en-US" : "pt-BR");
  const { ai, apiKey } = useAgentSession();
  const [start, setStart] = useState(
    decadeManifest.periods.find((p) => p.start === initial.from)?.start ??
      decadeManifest.periods.at(-1)!.start,
  );
  const [a, setA] = useState(initial.a);
  const [c, setC] = useState(initial.c);
  const [selected, select] = useState("");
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
  const bridge = result?.bridges.find((b) => b.id === selected) ?? result?.bridges[0];
  return (
    <div className="h-full overflow-auto">
      <main className="mx-auto max-w-4xl space-y-5 p-5">
        <header>
          <h2 className="text-xl font-semibold">
            {tr("Descoberta por década · Atlas PubMed", "Discovery by decade · PubMed atlas")}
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
            if (a && c && a !== c) search.mutate({ data: { start, a, c } });
          }}
        >
          <label className="block text-sm font-medium">
            {tr("Década de publicação", "Publication decade")}{" "}
            <select
              className="rounded border bg-background p-2"
              aria-label={tr("Década de publicação", "Publication decade")}
              value={start}
              onChange={(event) => {
                setStart(Number(event.target.value));
                search.reset();
              }}
            >
              {decadeManifest.periods.map((p) => (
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
            <p className="text-sm text-muted-foreground">
              {fmt(result.bridgeCount)}{" "}
              {tr(
                "descritores coocorrem com os dois extremos.",
                "descriptors are co-indexed with both endpoints.",
              )}
            </p>
            {bridge && (
              <label className="block text-sm">
                {tr("Ponte a investigar", "Bridge to investigate")}{" "}
                <select
                  className="w-full rounded border bg-background p-2"
                  value={bridge.id}
                  onChange={(e) => select(e.target.value)}
                >
                  {result.bridges.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label} · {fmt(b.ab)} / {fmt(b.bc)}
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
                start: result.start,
                revision: result.revision,
                path: [a, bridge.id, c],
              }}
            />
          </>
        )}
      </main>
    </div>
  );
}
