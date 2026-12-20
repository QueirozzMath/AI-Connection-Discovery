import { useMemo, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import { useQuery } from "@tanstack/react-query";
import { archiveCatalog, getArchivePeriod, loadArchiveExamples } from "@/lib/archive-atlas";
import type { ScienceGraph } from "@/lib/science-data";

export function ArchiveConceptBrowser({graph, matches, onSelect}: {graph: ScienceGraph; matches: Set<number> | null; onSelect: (id: string) => void}) {
  const en = useLanguage().language === "en";
  const [query, setQuery] = useState("");
  const [category,setCategory] = useState("");
  const [page,setPage] = useState(0);
  const nodes = useMemo(() => graph.nodes.filter((n,i) => (!matches || matches.has(i)) && (!category || n.cat === category) && n.label.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>b.pubs-a.pubs), [graph,matches,category,query]);
  const locale=en?"en-US":"pt-BR";
  return <section className="h-full overflow-auto p-4 space-y-4 bg-background">
    <h2 className="text-xl font-semibold">{en?"Explore MeSH concepts":"Explorar conceitos MeSH"}</h2>
    <p className="text-sm text-muted-foreground">{en?"Counts from the selected graph period; select a concept to inspect its links.":"Contagens do período selecionado; selecione um conceito para inspecionar suas conexões."}</p>
    <div className="flex flex-wrap gap-2">
      <input className="rounded border border-border bg-background p-2 text-sm" aria-label={en?"Find concept":"Buscar conceito"} placeholder={en?"Search MeSH":"Buscar MeSH"} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
      <select className="rounded border border-border bg-background p-2 text-sm" aria-label={en?"Area":"Área"} value={category} onChange={e=>{setCategory(e.target.value);setPage(0)}}><option value="">{en?"All areas":"Todas as áreas"}</option>{graph.categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>
    </div>
    <div className="divide-y divide-border">{nodes.slice(page*30,page*30+30).map(n=><button key={n.id} onClick={()=>onSelect(n.id)} className="w-full flex items-center justify-between gap-3 p-3 text-left hover:bg-secondary"><span>{n.label}<small className="block text-muted-foreground">{n.id} · {n.tree}</small></span><span className="tabular-nums">{n.pubs.toLocaleString(locale)}</span></button>)}</div>
    <div className="flex justify-between items-center"><button disabled={!page} onClick={()=>setPage(p=>p-1)} className="underline disabled:opacity-40">{en?"Previous":"Anterior"}</button><span>{nodes.length.toLocaleString(locale)} {en?"concepts":"conceitos"}</span><button disabled={(page+1)*30>=nodes.length} onClick={()=>setPage(p=>p+1)} className="underline disabled:opacity-40">{en?"Next":"Próxima"}</button></div>
  </section>
}

export function ArchiveArticleNotice({graph, selectedIds,start,end}: {graph:ScienceGraph; selectedIds:string[]; start:number; end:number}) {
 const en=useLanguage().language==="en";
 const node=selectedIds.length===1 ? graph.nodes.find(n=>n.id===selectedIds[0]) : undefined;
 const period = getArchivePeriod(start,end);
 const examples = useQuery({queryKey:["archive-examples",archiveCatalog.revision,period.file], queryFn:()=>loadArchiveExamples(period),enabled:!!node,staleTime:Infinity});
 const exampleIds = node ? examples.data?.byConcept[node.id] ?? [] : [];
 const query=node? `"${node.label}"[MeSH Terms] AND (${start}:${end}[dp])` : "";
 return <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
   <h3 className="font-semibold">{en?"Article access":"Acesso aos artigos"}</h3>
   {node && <p>{node.pubs.toLocaleString(en?"en-US":"pt-BR")} {en?"records associated with this concept in the audited period":"registros associados a este conceito no período auditado"}.</p>}
   {!node && <p className="text-muted-foreground">{en?"Select one concept to see records from this corpus.":"Selecione um conceito para ver registros deste corpus."}</p>}
   {node && examples.isPending && <p>{en?"Loading examples…":"Carregando exemplos…"}</p>}
   {node && examples.isError && <button className="underline" onClick={()=>void examples.refetch()}>{en?"Retry examples":"Tentar exemplos novamente"}</button>}
   {exampleIds.length>0 && <div className="space-y-2"><p className="text-xs text-muted-foreground">{en?"Up to 3 examples (highest PMIDs, not representative or evidence-ranked)":"Até 3 exemplos (maiores PMIDs, sem representatividade ou ranking de evidência)"}</p>
     {exampleIds.map(id=>{const article=examples.data?.articles[id];return article ? <a className="block underline text-primary" key={id} target="_blank" rel="noreferrer" href={"https://pubmed.ncbi.nlm.nih.gov/"+id+"/"}>{article[1] || "PMID "+id} <span className="text-xs text-muted-foreground">({article[0]} · PMID {id})</span></a>:null})}</div>}
   <p className="text-muted-foreground">{en?"Exact article lists require the connected engine. The online PubMed search is independent and may have different records.":"A listagem exata dos artigos exige o motor conectado. A consulta ao PubMed online é independente e pode retornar registros diferentes."}</p>
   {node && <a href={"https://pubmed.ncbi.nlm.nih.gov/?term="+encodeURIComponent(query)} target="_blank" rel="noreferrer" className="text-primary underline">{en?"Search concept on PubMed":"Consultar conceito no PubMed"}</a>}
 </div>
}
