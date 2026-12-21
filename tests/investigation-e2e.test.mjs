import test from "node:test";
import assert from "node:assert/strict";
import { investigate } from "../src/lib/investigation/core.ts";

const nodes = ["Alpha", "Beta", "Gamma", "Delta", "Omega"].map((label,i)=>({id:"D"+i,label,aliases:[]}));
const task = { a:"Alpha", c:"Omega", cutoff:2018, plans:[{nodes,arms:[[],[],[],[]]}], language:"pt", mode:"graph-adaptive" };
const stages = ["initial-evidence","followup-evidence-1","followup-evidence-2","generate","falsify"];
const abstract = "The comparison found an association in the supplied observations. Independent replication was not established.";
function fixture(breakModel=false) {
  const calls=[];
  return {calls, io:{
    retrieve:async(query,cutoff,limit)=>{
      assert.equal(cutoff,2018); assert.equal(limit,5);
      const i=Number(query.arm?.slice(1))-1;
      const mesh=nodes.slice(i,i+2);
      const papers=[0,1].map(j=>({pmid:String(10000+i*10+j),year:2017,title:"Fixture",abstract,mesh}));
      return {request:query.terms.join(" AND "),papers:[...papers,papers[0],{...papers[0],pmid:"999999",year:2019}]};
    },
    model:async(stage,_system,prompt,validate)=>{
      calls.push(stage);
      if(breakModel) throw new Error("Provider quota");
      const data=JSON.parse(prompt);
      let output;
      if(stage.includes("evidence")){
        output={observations:data.arms.flatMap(arm=>{
          const pmid=data.receipts.find(r=>r.query.arm===arm.id)?.pmids[0];
          return pmid?[{pmid,excerpt:"The comparison found an association",observation:"Association only; context remains uncertain.",claim:{arm:arm.id,from:arm.a.id,to:arm.b.id,relation:"associates",stance:"supports",species:"unknown",tissue:"unknown",condition:"unknown"}}]:[];
        }),queries:[]};
      }else if(stage==="generate"){
        output={candidates:[{mechanism:"M1",title:"Conditional association",hypothesis:"A four-arm association may exist.",alternative:"Shared context may explain the pattern.",prediction:"A reproducible association across records.",comparator:"Matched records with no shared descriptor.",outcome:"Association statistic.",falsifier:"No reproducible association.",notes:data.notes.map(n=>n.id)}]};
      }else{
        output={reviews:[{candidate:"H1",verdict:"exploratory",critique:"Co-indexing is not causal evidence.",conflictingNotes:[],nextTest:"Compare reproducibility on independent literature."}]};
      }
      return {data:validate?validate(output):output,model:"fixture",provider:"fixture",attempts:1};
    },
  }};
}
test("P0 integration with four exact arms, temporal filtering, dossier validation and agent messages (simulated adapters)",async()=>{
  const {calls,io}=fixture();
  const result=await investigate(task,io);
  assert.deepEqual(calls,stages);
  assert.equal(result.graph.paths[0].length,4);
  assert.ok(result.mechanisms[0].bibliographicFloor);
  assert.equal(result.papers.length,8);
  assert.ok(result.papers.every(p=>p.year<=2018));
  assert.equal(result.candidates.length,1);
  assert.equal(result.reviews.length,1);
  assert.ok(result.dialogue.some(d=>d.stage==="generate"));
  assert.ok(result.dialogue.some(d=>d.stage==="falsify"));
  assert.equal(result.trace.length,5);
  assert.equal(result.warnings.length,0);
});
test("P0 returns an inconclusive evidence audit, never a fabricated proposal, when provider quota fails",async()=>{
  const {calls,io}=fixture(true);
  const result=await investigate(task,io);
  assert.deepEqual(calls,stages);
  assert.equal(result.papers.length,8);
  assert.equal(result.trace.length,0);
  assert.equal(result.candidates.length,0);
  assert.ok(result.warnings.some(w=>w.includes("Provider quota")));
  assert.ok(result.warnings.some(w=>w.includes("inconclusive")));
});

test("P0 rejects a nonempty but entirely fabricated extraction before accepting a provider result",async()=>{
  const {io}=fixture();
  const original=io.model;
  let checked=false;
  io.model=async(stage,system,prompt,validate)=>{
    if(stage==="initial-evidence"){
      assert.throws(()=>validate({observations:[{pmid:"99999999",excerpt:"an invented phrase",observation:"Unsupported",claim:null}],queries:[]}),/failed citation/);
      checked=true;
    }
    return original(stage,system,prompt,validate);
  };
  const result=await investigate(task,io);
  assert.ok(checked);
  assert.equal(result.candidates.length,1);
});
