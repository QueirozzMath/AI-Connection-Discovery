import {test} from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { topVisual, bridgeAblation, enumerateClosed, enumerateOpen, rankFrontier } from "../src/lib/investigation/full-graph.ts";
test("a rare bridge outside the 160 strongest neighbors is recovered by inference",()=>{
 const a=0,c=1,b=2;
 const rows=new Map([[a,[[b,2],...Array.from({length:170},(_,i)=>[i+3,10])]], [c,[[b,2],...Array.from({length:170},(_,i)=>[i+173,10])]]]);
 const counts=new Map(Array.from({length:343},(_,i)=>[i,100]));
 const full=enumerateClosed(a,c,rows,counts,10000,[],[],2);
 assert.deepEqual(full.map(p=>p.ranks),[[a,b,c]]);
 assert.equal(topVisual(rows.get(a),x=>x[1],x=>x[0]).length,160);
 assert.deepEqual(bridgeAblation(a,c,rows,counts,10000),{full:1,visual:0,lost:1,retention:0,top12Retained:0});
});
test("bounded frontier recovers simple 3/4-edge paths only with two records per arm",()=>{
 const rows=new Map([[0,[[1,3],[2,1]]],[1,[[0,3],[3,4],[4,5]]],[5,[[3,3],[6,4],[2,1]]],[6,[[5,4],[4,6]]]]);
 const counts=new Map(Array.from({length:7},(_,i)=>[i,20]));
 const out=enumerateClosed(0,5,rows,counts,1000,[1],[6],4);
 assert.deepEqual(out.map(p=>p.ranks).sort(),[[0,1,3,5],[0,1,4,6,5]]);
 assert.ok(out.every(p=>p.supports.every(w=>w>=2)));
 assert.equal(enumerateClosed(0,5,rows,counts,1000,[1],[6],2).length,0);
});
test("open search checks full A adjacency, rejects known direct pairs and self cycles",()=>{
 const rows=new Map([[0,[[1,3],[2,1]]],[1,[[0,3],[2,10],[3,4],[4,1]]]]);
 const counts=new Map(Array.from({length:5},(_,i)=>[i,20]));
 const out=enumerateOpen(0,rows,counts,1000,[1]);
 assert.deepEqual(out.map(p=>p.ranks),[[0,1,3]]);
 assert.deepEqual(rankFrontier(rows.get(0),0,counts,1000,new Set([0])),[1]);
});
test("real audited early-period ablation agrees with exact graph intersections",()=>{
 const d=JSON.parse(readFileSync(new URL("../src/lib/early-period.json",import.meta.url),"utf8"));
 const rows=new Map(d.nodes.map(([r])=>[r,[]])), counts=new Map(d.nodes.map(([r,n])=>[r,n]));
 for(const [a,b,w] of d.edges){rows.get(a).push([b,w]);rows.get(b).push([a,w]);}
 const ranks=[...rows.keys()].slice(0,20);
 let checked=0;
 for(const a of ranks)for(const c of ranks){if(a>=c)continue;
  const outcome=bridgeAblation(a,c,rows,counts,d.records);
  const right=new Map(rows.get(c));
  assert.equal(outcome.full,rows.get(a).filter(([b,w])=>w>=2&&(right.get(b)||0)>=2).length);
  assert.ok(outcome.visual<=outcome.full);checked++;
 }
 assert.equal(checked,190);
});
test("three and four edges can use frontier neighbors beyond the 160 visible edges",()=>{
 const a=0,c=1,b=2,d=3,e=4,f=5;
 const rowA=[[b,3],...Array.from({length:161},(_,i)=>[i+6,10])];
 const rowC=[[d,3],[f,3],...Array.from({length:161},(_,i)=>[i+167,10])];
 const rows=new Map([[a,rowA],[c,rowC],[b,[[d,4],[e,3]]],[d,[[b,4]]],[f,[[e,3]]]]);
 const counts=new Map(Array.from({length:328},(_,i)=>[i,100]));
 const paths=enumerateClosed(a,c,rows,counts,10000,[b],[d,f],4);
 assert.ok(paths.some(p=>p.ranks.join(",")===[a,b,d,c].join(",")));
 assert.ok(paths.some(p=>p.ranks.join(",")===[a,b,e,f,c].join(",")));
 assert.ok(!topVisual(rowA,x=>x[1],x=>x[0]).some(([id])=>id===b));
 assert.ok(!topVisual(rowC,x=>x[1],x=>x[0]).some(([id])=>id===d));
});
