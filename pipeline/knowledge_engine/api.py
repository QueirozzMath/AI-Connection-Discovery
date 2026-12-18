"""Read-only bounded HTTP service. Stop the writer before serving its catalog."""
import argparse
import hmac
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
import sqlite3
from pathlib import Path
import duckdb
from .store import connect, metadata
from .queries import articles,graph,evidence,neighbors,overview,bridges
from .retrieval import Retrieval
from .search_index import IndexUnavailable
from .discovery import concepts, discover, validate_plan, RevisionMismatch

def handler(db,catalog,vocab,layout,token,retrieval):
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(30)
        def respond(self,code,payload):
            raw=json.dumps(payload,ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type","application/json; charset=utf-8")
            self.send_header("Content-Length",str(len(raw)))
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            self.wfile.write(raw)
        def authorized(self):
            if token and not hmac.compare_digest(self.headers.get("Authorization",""),"Bearer "+token):
                self.respond(401,{"error":"Unauthorized"});return False
            return True
        def do_GET(self):
            if not self.authorized(): return
            if self.path=="/metadata": self.respond(200,catalog)
            elif self.path=="/search-index":
                try:self.respond(200,retrieval.status(catalog["end"]))
                except IndexUnavailable:self.respond(503,{"error":"Index unavailable"})
            else: self.respond(404,{"error":"Not found"})
        def do_POST(self):
            if not self.authorized(): return
            methods={"/graph":lambda d:graph(db,d,catalog,vocab,layout),"/articles":lambda d:articles(db,d,catalog,vocab),
                     "/evidence":retrieval.evidence,"/search":retrieval.search,"/index-status":lambda d:retrieval.status(d.get("cutoff")),"/neighbors":lambda d:neighbors(db,d,catalog,vocab),
                     "/overview":lambda d:overview(db,d,catalog,vocab),"/bridges":lambda d:bridges(db,d,catalog,vocab),
                     "/concepts":lambda d:concepts(db,d,catalog,vocab),"/discover":lambda d:discover(db,d,catalog,vocab),
                     "/validate-plan":lambda d:validate_plan(db,d,catalog,vocab)}
            if self.path not in methods: return self.respond(404,{"error":"Not found"})
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=100000: return self.respond(413,{"error":"Payload too large"})
                data=json.loads(self.rfile.read(n))
                if not isinstance(data,dict): raise ValueError("Expected object")
                result=methods[self.path](data)
                self.respond(200,result)
            except RevisionMismatch: self.respond(409,{"error":"Catalog revision changed; rediscover paths"})
            except (ValueError,TypeError,KeyError): self.respond(400,{"error":"Invalid query"})
            except (duckdb.Error,sqlite3.Error,IndexUnavailable): self.respond(503,{"error":"Query failed; not evidence of absence"})
    return Handler

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root",type=Path,default=Path("pipeline/data/knowledge-engine"))
    ap.add_argument("--host",default="127.0.0.1")
    ap.add_argument("--port",type=int,default=8090)
    ap.add_argument("--vocab",type=Path,default=Path("public/data/mesh-vocabulary.json.gz"))
    ap.add_argument("--layout",type=Path,default=Path("public/data/graph-2018.json"))
    args=ap.parse_args()
    token=os.getenv("MAP_API_TOKEN","")
    if args.host not in ("127.0.0.1","::1","localhost") and not token:
        ap.error("Non-loopback binding requires MAP_API_TOKEN")
    with connect(args.root,readonly=True) as db:
        cat=metadata(db)
        print(json.dumps(cat),flush=True)
        retrieval=Retrieval(args.root,db,cat,str(args.vocab))
        try: HTTPServer((args.host,args.port),handler(db,cat,str(args.vocab),str(args.layout),token,retrieval)).serve_forever()
        finally: retrieval.close()
if __name__=="__main__":
    main()
