"""Export small, revisioned derived data only; never publish titles or abstracts."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import tempfile
from .store import connect,metadata
from .queries import graph,overview,neighbors

def export(db,catalog,root,start,end,vocab,layout):
    # Immutable revision+period bundle; write manifest last so clients see complete exports only.
    if not 1800<=start<=end<=2100: raise ValueError("Invalid period")
    out=root/catalog["revision"]/f"{start}-{end}"
    if out.exists(): raise FileExistsError("Immutable atlas export already exists")
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        stage=Path(temp)/"bundle";stage.mkdir()
        data={"start":start,"end":end}
        g=graph(db,data,catalog,vocab,layout)
        o=overview(db,data,catalog,vocab)
        metrics={}
        def write(name,obj):
            payload=json.dumps(obj,ensure_ascii=False,separators=(",",":")).encode()
            (stage/name).write_bytes(payload)
            metrics[name]={"bytes":len(payload),"sha256":hashlib.sha256(payload).hexdigest()}
        write("graph.json",g);write("overview.json",o)
        # Shards by MeSH ID for visible nodes; do not scan pair_year again for every node.
        adj={n["id"]:[] for n in g["nodes"]}
        for (i,j,w),ev in zip(g["edges"],g["edgeEvidence"]):
            a,b=g["nodes"][i],g["nodes"][j]
            adj[a["id"]].append({"id":b["id"],"label":b["label"],"weight":w,"evidence":ev})
            adj[b["id"]].append({"id":a["id"],"label":a["label"],"weight":w,"evidence":ev})
        # Single compact adjacency file for the bounded visible graph; no corpus download.
        write("adjacency.json",{k:sorted(v,key=lambda x:(-x["evidence"],-x["weight"],x["id"])) for k,v in adj.items()})
        write("manifest.json",{"catalog":catalog,"period":[start,end],"files":dict(metrics),"kind":"derived-visible-subgraph",
                               "note":"No article texts; adjacency is limited to visible graph. Not a historical indexing snapshot."})
        stage.replace(out)
    return out

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root",type=Path,default=Path("pipeline/data/knowledge-engine"))
    ap.add_argument("--out",type=Path,required=True)
    ap.add_argument("--start",type=int)
    ap.add_argument("--end",type=int)
    ap.add_argument("--vocab",default="public/data/mesh-vocabulary.json.gz")
    ap.add_argument("--layout",default="public/data/graph-2018.json")
    a=ap.parse_args()
    with connect(a.root,readonly=True) as db:
        cat=metadata(db)
        print(export(db,cat,a.out,a.start or cat["start"],a.end or cat["end"],a.vocab,a.layout))
if __name__=="__main__":main()
