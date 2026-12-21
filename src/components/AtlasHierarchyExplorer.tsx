import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronRight, Network, Search } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ArchiveArticles } from "@/components/ArchiveArticles";
import { meshVocabulary, type MeshDescriptor } from "@/lib/bundled-articles";
import { loadAtlasPositions } from "@/lib/mesh-overview";
import { archiveCatalog } from "@/lib/archive-atlas";
import { catColor } from "@/lib/science-data";
const paths = (d: MeshDescriptor) => (d[2].length ? d[2] : [`X.${d[0]}`]);
const belongs = (tree: string, branch: string) =>
  !branch ||
  (branch.length === 1
    ? tree.startsWith(branch)
    : tree === branch || tree.startsWith(branch + "."));
export function AtlasHierarchyExplorer({
  start,
  end,
  operator,
}: {
  start: number;
  end: number;
  operator: "and" | "or";
}) {
  const en = useLanguage().language === "en",
    tr = (pt: string, eng: string) => (en ? eng : pt),
    fmt = (n: number) => n.toLocaleString(en ? "en-US" : "pt-BR");
  const vocabulary = useQuery({
    queryKey: ["mesh-vocabulary-2026"],
    queryFn: meshVocabulary,
    staleTime: Infinity,
  });
  const categories = useQuery({
    queryKey: ["atlas-category-labels"],
    queryFn: () => loadAtlasPositions(archiveCatalog.revision),
    staleTime: Infinity,
  });
  const [path, setPath] = useState<string[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [query, setQuery] = useState(""),
    [articleSearch, setArticleSearch] = useState("");
  const branch = path.at(-1) ?? "",
    clean = query.trim().toLocaleLowerCase(),
    descriptors = vocabulary.data?.descriptors;
  const dictionary = useMemo(
    () => new Map(descriptors?.map((m) => [m[0], m]) ?? []),
    [descriptors],
  );
  const treeLabels = useMemo(() => {
    const out = new Map<string, MeshDescriptor>();
    for (const d of descriptors ?? []) for (const tree of paths(d)) out.set(tree, d);
    return out;
  }, [descriptors]);
  const scope = useMemo(
    () =>
      !descriptors
        ? []
        : clean
          ? descriptors.filter(
              (d) =>
                (d[0] + " " + d[1]).toLocaleLowerCase().includes(clean) ||
                d[3].some((v) => v.toLocaleLowerCase().includes(clean)),
            )
          : descriptors.filter((d) => paths(d).some((t) => belongs(t, branch))),
    [descriptors, branch, clean],
  );
  const groups = useMemo(() => {
    if (clean) return [];
    const out = new Map<string, Set<string>>(),
      depth = branch.length === 1 ? 1 : branch ? branch.split(".").length : 0;
    for (const d of scope)
      for (const tree of paths(d))
        if (belongs(tree, branch)) {
          const id = branch
            ? tree
                .split(".")
                .slice(0, depth + 1)
                .join(".")
            : tree[0]!;
          if (id === branch) continue;
          const current = out.get(id) ?? new Set<string>();
          current.add(d[0]);
          out.set(id, current);
        }
    return [...out].sort(([a], [b]) => a.localeCompare(b));
  }, [scope, branch, clean]);
  const leaves = useMemo(
    () => scope.filter((d) => clean || !groups.length || paths(d).includes(branch)).slice(0, 240),
    [scope, groups, branch, clean],
  );
  const name = (id: string) =>
    categories.data?.categories.find((c) => c.id === id)?.label ??
    treeLabels.get(id)?.[1] ??
    (id === "X"
      ? tr("Sem posição na árvore", "No tree position")
      : `${tr("Ramo", "Branch")} ${id}`);
  const branchRoots = useMemo(() => {
    if (!branch || clean) return [];
    const result = new Map<string, MeshDescriptor>();
    for (const d of scope)
      for (const tree of paths(d)) {
        if (!belongs(tree, branch)) continue;
        const codes = tree.split(".");
        for (let depth = 1; depth <= codes.length; depth++) {
          const prefix = codes.slice(0, depth).join(".");
          if (!belongs(prefix, branch)) continue;
          const item = treeLabels.get(prefix);
          if (item) {
            result.set(item[0], item);
            break;
          }
        }
      }
    const roots = [...result.values()].map((d) => ({ id: d[0], label: d[1], explode: true }));
    return roots.map((c) => c.label).join("").length + roots.length * 15 <= 1400 ? roots : [];
  }, [scope, branch, clean, treeLabels]);
  const concepts = selected
    .map((id) => dictionary.get(id))
    .filter((d): d is MeshDescriptor => !!d)
    .map((d) => ({ id: d[0], label: d[1] }));
  const effective = concepts.length ? concepts : branchRoots,
    effectiveOperator = concepts.length ? operator : "or";
  const choose = (id: string) => {
    setSelected((cur) =>
      cur.includes(id) ? cur.filter((v) => v !== id) : cur.length < 12 ? [...cur, id] : cur,
    );
    setArticleSearch("");
  };
  const reset = () => {
    setSelected([]);
    setQuery("");
    setArticleSearch("");
  };
  if (vocabulary.isError)
    return (
      <div className="p-6">
        <p>
          {tr(
            "Não foi possível carregar o vocabulário MeSH.",
            "MeSH vocabulary could not be loaded.",
          )}
        </p>
        <Button onClick={() => void vocabulary.refetch()}>{tr("Tentar novamente", "Retry")}</Button>
      </div>
    );
  if (!descriptors)
    return (
      <p className="p-6" role="status">
        {tr("Carregando o vocabulário MeSH completo…", "Loading the full MeSH vocabulary…")}
      </p>
    );
  return (
    <div className="h-full overflow-auto p-4 space-y-4" data-tour="explorer">
      <header>
        <h2 className="font-display text-lg flex gap-2 items-center">
          <Network className="size-5 text-primary" />
          {tr("Conexões entre assuntos e artigos", "Connections between topics and articles")}
        </h2>
        <p className="text-xs text-muted-foreground mt-1">
          MeSH {vocabulary.data?.version} · {fmt(descriptors.length)}{" "}
          {tr("descritores", "descriptors")} · {fmt(vocabulary.data?.term_count ?? 0)}{" "}
          {tr("termos", "terms")} · PubMed
        </p>
      </header>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setArticleSearch(query.trim().slice(0, 160));
        }}
      >
        <div className="relative flex-1">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input
            className="pl-9"
            value={query}
            maxLength={160}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr(
              "Título, PMID, descritor ou sinônimo MeSH…",
              "Title, PMID, descriptor or MeSH synonym…",
            )}
            aria-label={tr(
              "Encontrar artigo, descritor ou termo MeSH",
              "Find an article, descriptor or MeSH term",
            )}
          />
        </div>
        <Button variant="outline" type="submit">
          {tr("Buscar artigos", "Search articles")}
        </Button>
      </form>
      <nav
        aria-label={tr("Caminho MeSH", "MeSH path")}
        className="flex flex-wrap gap-1 items-center text-xs"
      >
        <button
          className="rounded bg-secondary px-2 py-2"
          onClick={() => {
            setPath([]);
            reset();
          }}
        >
          {tr("Todas as categorias", "All categories")}
        </button>
        {path.map((id, i) => (
          <span className="flex items-center gap-1" key={id}>
            <ChevronRight className="size-3" />
            <button
              className="rounded border border-primary/40 px-2 py-2 text-primary"
              onClick={() => {
                setPath(path.slice(0, i + 1));
                reset();
              }}
            >
              {name(id)}
            </button>
          </span>
        ))}
      </nav>
      {!!selected.length && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {tr("Descritores selecionados", "Selected descriptors")}
          </span>
          {concepts.map((c) => (
            <button
              key={c.id}
              className="rounded-full border border-primary/40 px-3 py-1 text-xs text-primary hover:bg-primary/10"
              onClick={() => choose(c.id)}
            >
              {c.label} ×
            </button>
          ))}
          <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
            {tr("Limpar", "Clear")}
          </Button>
        </div>
      )}
      <section className="rounded-xl border border-border bg-sidebar/60 p-4">
        <div className="flex items-center gap-3">
          <span
            className="size-4 rounded-full ring-4 ring-primary/10"
            style={{ background: catColor(branch[0] ?? "X") }}
          />
          <div>
            <h3 className="font-display font-semibold">
              {clean
                ? tr("Resultados no vocabulário MeSH", "MeSH vocabulary results")
                : branch
                  ? name(branch)
                  : tr("Árvore MeSH", "MeSH tree")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {fmt(scope.length)} {tr("descritores neste contexto", "descriptors in this context")}
            </p>
          </div>
        </div>
        <div className="ml-2 mt-3 border-l-2 border-primary/30 pl-5 space-y-2">
          {groups.map(([id, members]) => (
            <button
              key={id}
              data-tour="mesh-branch"
              onClick={() => {
                setPath([...path, id]);
                reset();
              }}
              className="relative w-full flex items-center gap-3 text-left rounded-lg border border-border bg-background p-3 hover:border-primary before:absolute before:-left-5 before:w-5 before:border-t before:border-primary/30"
            >
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ background: catColor(id[0]!) }}
              />
              <span className="flex-1 text-sm">
                {name(id)}
                <span className="block text-xs text-muted-foreground font-mono">
                  {id} · {fmt(members.size)} {tr("descritores", "descriptors")}
                </span>
              </span>
              <ChevronRight className="size-4" />
            </button>
          ))}
          {leaves.map((d) => (
            <button
              key={d[0]}
              aria-pressed={selected.includes(d[0])}
              onClick={() => choose(d[0])}
              disabled={selected.length >= 12 && !selected.includes(d[0])}
              className="relative w-full rounded-lg border border-border p-3 text-left text-sm aria-pressed:border-primary aria-pressed:bg-primary/15 hover:bg-secondary disabled:opacity-50 before:absolute before:-left-5 before:top-1/2 before:w-5 before:border-t before:border-primary/30"
            >
              <span className="text-primary">● </span>
              {d[1]}
              <span className="block text-xs text-muted-foreground">
                {d[0]} · {paths(d).join(" · ")}
                {d[3].length
                  ? " · " + d[3].length + " " + tr("termos relacionados", "related terms")
                  : ""}
              </span>
            </button>
          ))}
        </div>
        {!scope.length && (
          <p className="text-sm text-muted-foreground pt-3">
            {tr(
              "Nenhum descritor encontrado. Use Buscar artigos para pesquisar título ou PMID.",
              "No descriptor found. Use Search articles to search by title or PMID.",
            )}
          </p>
        )}
        {leaves.length === 240 && (
          <p className="mt-3 text-xs text-muted-foreground">
            {tr(
              "Mostrando 240 descritores. Refine a busca ou navegue na árvore.",
              "Showing 240 descriptors. Narrow your search or navigate the tree.",
            )}
          </p>
        )}
      </section>
      <div className="flex justify-center text-xs text-primary items-center gap-2">
        <BookOpen className="size-4" />
        {tr("Assuntos conectados aos artigos", "Topics connected to articles")}
      </div>
      {branch && !effective.length && !articleSearch && (
        <p className="text-sm text-muted-foreground">
          {tr(
            "Selecione um descritor ou ramo mais específico para filtrar as publicações. A lista abaixo mostra todo o período.",
            "Select a descriptor or a more specific branch to filter publications. The list below covers the whole period.",
          )}
        </p>
      )}
      {articleSearch && (
        <div className="flex items-center gap-2 text-sm">
          <span>
            {tr("Busca por título/PMID", "Title/PMID search")}: {articleSearch}
          </span>
          <button className="text-primary underline" onClick={() => setArticleSearch("")}>
            {tr("Limpar", "Clear")}
          </button>
        </div>
      )}
      <ArchiveArticles
        key={
          start +
          ":" +
          end +
          ":" +
          effectiveOperator +
          ":" +
          effective.map((c) => c.id).join(",") +
          ":" +
          articleSearch
        }
        start={start}
        end={end}
        concepts={effective}
        operator={effectiveOperator}
        search={articleSearch}
        onSelect={(id) => {
          if (dictionary.has(id)) {
            setSelected([id]);
            setArticleSearch("");
            setQuery("");
          }
        }}
      />
    </div>
  );
}
