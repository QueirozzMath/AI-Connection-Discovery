// Exact adjacency is independent of renderer limits. A search may bound its
// frontier, but every row read from the corpus contains every audited neighbor.
export type Row = [number, number][];
export type Path = { ranks: number[]; supports: number[]; score: number };
export const VISUAL_NEIGHBORS = 160;
export const topVisual = <T>(items: T[], weight: (x: T) => number, tie: (x: T) => number) =>
  [...items].sort((a,b) => weight(b)-weight(a) || tie(a)-tie(b)).slice(0, VISUAL_NEIGHBORS);
export function pathScore(ranks: number[], supports: number[], counts: Map<number,number>, records: number) {
  const relevance = Math.min(...supports.map((w,i)=> Math.min(1,w / Math.sqrt((counts.get(ranks[i]!)||1)*(counts.get(ranks[i+1]!)||1)))));
  const specificity = ranks.slice(1,-1).reduce((s,r)=>s+Math.log(Math.max(1,records/(counts.get(r)||1)))/Math.log(Math.max(2,records)),0)/(ranks.length-2);
  const reliability = -Math.expm1(-Math.min(...supports)/4);
  return relevance * specificity * reliability / (1 + 0.25*(ranks.length-3));
}
export function rankFrontier(row: Row, endpoint: number, counts: Map<number,number>, records: number, forbidden: Set<number>) {
  return row.filter(([rank,w])=>w>=2 && !forbidden.has(rank)).map(([rank,w])=>({rank, score: Math.min(1,w/Math.sqrt((counts.get(endpoint)||1)*(counts.get(rank)||1))) * Math.log(Math.max(1,records/(counts.get(rank)||1))) * -Math.expm1(-w/4)})).sort((a,b)=>b.score-a.score||a.rank-b.rank).map(x=>x.rank);
}
export function enumerateClosed(a:number,c:number,rows:Map<number,Row>,counts:Map<number,number>,records:number,leftFrontier:number[],rightFrontier:number[],maxEdges:number) {
  const left=new Map(rows.get(a)!), right=new Map(rows.get(c)!);
  const paths:Path[]=[]; const seen=new Set<string>();
  const add=(ranks:number[],supports:number[])=>{
    if(new Set(ranks).size!==ranks.length || supports.some(w=>w<2))return;
    const k=ranks.join(":");if(seen.has(k))return;seen.add(k);
    paths.push({ranks,supports,score:pathScore(ranks,supports,counts,records)});
  };
  for(const [b,ab] of left){const bc=right.get(b);if(bc)add([a,b,c],[ab,bc]);}
  if(maxEdges>=3){
    for(const b of leftFrontier)for(const [d,bd] of rows.get(b)??[]){const dc=right.get(d);if(dc)add([a,b,d,c],[left.get(b)!,bd,dc]);}
    for(const d of rightFrontier)for(const [b,bd] of rows.get(d)??[]){const ab=left.get(b);if(ab)add([a,b,d,c],[ab,bd,right.get(d)!]);}
  }
  if(maxEdges>=4)for(const b of leftFrontier)for(const d of rightFrontier){
    const dRow=new Map(rows.get(d)??[]);
    for(const [e,be] of rows.get(b)??[]){const ed=dRow.get(e);if(ed)add([a,b,e,d,c],[left.get(b)!,be,ed,right.get(d)!]);}
  }
  return paths.sort((x,y)=>y.score-x.score||x.ranks.join(":").localeCompare(y.ranks.join(":")));
}
export function enumerateOpen(a:number,rows:Map<number,Row>,counts:Map<number,number>,records:number,frontier:number[],factor?:(r:number[],w:number[])=>number){
  const left=new Map(rows.get(a)!);const byEnd=new Map<number,Path>();
  for(const b of frontier)for(const [c,bc] of rows.get(b)??[]){
    if(c===a||c===b||left.has(c)||bc<2)continue;
    const ranks=[a,b,c],supports=[left.get(b)!,bc],score=pathScore(ranks,supports,counts,records)*(factor?.(ranks,supports)??1);
    if(!byEnd.has(c)||score>byEnd.get(c)!.score)byEnd.set(c,{ranks,supports,score});
  }
  return [...byEnd.values()].sort((x,y)=>y.score-x.score||x.ranks[2]!-y.ranks[2]!);
}
/** Controlled structural ablation: same exact A/C rows and floor, but cap each
 * selected endpoint at 160 strongest weighted neighbors before intersection. */
export function bridgeAblation(a:number,c:number,rows:Map<number,Row>,counts:Map<number,number>,records:number){
  const complete=enumerateClosed(a,c,rows,counts,records,[],[],2);
  const visual=new Map([[a,topVisual(rows.get(a)!,x=>x[1],x=>x[0])],[c,topVisual(rows.get(c)!,x=>x[1],x=>x[0])]]);
  const reduced=enumerateClosed(a,c,visual,counts,records,[],[],2);
  const found=new Set(reduced.map(x=>x.ranks[1]));
  return {full:complete.length,visual:reduced.length,lost:complete.length-reduced.length,retention:complete.length?reduced.length/complete.length:null,top12Retained:complete.slice(0,12).filter(x=>found.has(x.ranks[1])).length};
}
