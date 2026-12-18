"""Read-only bounded API queries over the imported snapshot (not a historical snapshot)."""
from __future__ import annotations
from functools import lru_cache
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
from .store import metadata

@lru_cache(maxsize=2)
def vocabulary(path):
    with gzip.open(path,"rt",encoding="utf-8") as f: raw=json.load(f)
    descriptors={r[0]:r for r in raw["descriptors"]}
    aliases={}
    for mid,label,trees,names in descriptors.values():
        for term in [mid,label,*names]:
            aliases.setdefault(normal(term),set()).add(mid)
    return descriptors,aliases

def normal(term):
    return " ".join(re.findall(r"[^\W_]+",term.lower(),re.UNICODE))

@lru_cache(maxsize=2)
def template(path):
    data=json.loads(Path(path).read_text())
    return data["categories"],{n["id"]:n for n in data["nodes"]}

def period(data,catalog):
    a,b=data.get("start"),data.get("end")
    if type(a) is not int or type(b) is not int or not 1800<=a<=b<=2100:
        raise ValueError("Invalid year interval")
    return a,b

def ids(value,max_count=4500):
    if not isinstance(value,list) or len(value)>max_count or any(not isinstance(x,str) or not re.fullmatch(r"D\d+",x) for x in value):
        raise ValueError("Invalid MeSH IDs")
    return sorted(set(value))

def concept(mid,label,desc,positions):
    r=desc.get(mid)
    tree=r[2][0] if r and r[2] else ""
    base=positions.get(mid)
    angle=int(hashlib.sha256(mid.encode()).hexdigest()[:8],16)/2**32*math.tau
    x,y=(base["x"],base["y"]) if base else (math.cos(angle)*80,math.sin(angle)*80)
    return {"id":mid,"label":r[1] if r else label or mid,"cat":tree[:1] or (base["cat"] if base else "X"),
            "tree":tree,"x":x,"y":y,"z":float(base.get("z",0)) if base else 0,
            "hx":base["hx"] if base else x,"hy":base["hy"] if base else y}

def graph(db,data,catalog,vocab_path,template_path):
    start,end=period(data,catalog)
    limit=data.get("limit",1200)
    if type(limit) is not int or not 1<=limit<=2000: raise ValueError("Node limit")
    categories,positions=template(template_path)
    desc,_=vocabulary(vocab_path)
    rows=db.execute("""SELECT mesh_id,sum(weight)::BIGINT pubs,sum(evidence)::BIGINT ev
        FROM node_year WHERE year BETWEEN ? AND ? GROUP BY mesh_id ORDER BY pubs DESC,mesh_id LIMIT ?""",[start,end,limit]).fetchall()
    selected=[r[0] for r in rows]
    edges=db.execute("""SELECT a,b,sum(weight)::BIGINT w,sum(evidence)::BIGINT ev
        FROM pair_year WHERE year BETWEEN ? AND ? AND a IN (SELECT unnest(?::VARCHAR[]))
        AND b IN (SELECT unnest(?::VARCHAR[])) GROUP BY a,b ORDER BY ev DESC,w DESC,a,b LIMIT 12000""",
        [start,end,selected,selected]).fetchall()
    nodes=[]
    for mid,pubs,ev in rows:
        n=concept(mid,None,desc,positions)
        n.update(pubs=pubs,evidencePubs=ev,deg=0,growth=0,growthAvailable=False)
        nodes.append(n)
    ix={n["id"]:i for i,n in enumerate(nodes)}
    edge_rows=[];evidence=[]
    for a,b,w,ev in edges:
        i,j=ix[a],ix[b]
        nodes[i]["deg"]+=1;nodes[j]["deg"]+=1
        edge_rows.append([i,j,w]);evidence.append(ev)
    n=db.execute("SELECT count(*) FROM articles WHERE year BETWEEN ? AND ?",[start,end]).fetchone()[0]
    total=db.execute("SELECT count(DISTINCT mesh_id) FROM node_year WHERE year BETWEEN ? AND ?",[start,end]).fetchone()[0]
    return {"nodes":nodes,"edges":edge_rows,"edgeEvidence":evidence,"categories":categories,"features":[],
        "model":{"type":"untrained-corpus","mean":[],"std":[],"coef":[],"intercept":0},
        "meta":{"source":catalog["source"],"cutoff_year":end,"corpus_max_year":catalog["end"],"n_nodes":len(nodes),
                "n_edges":len(edge_rows),"n_articles":n,"period_start":start,"period_end":end,"total_concepts":total,
                "node_limit":limit,"edge_limit":12000,"revision":catalog["revision"],"layout":"seed-positions-not-recomputed"}}

def articles(db,data,catalog,vocab_path):
    start,end=period(data,catalog)
    mids=ids(data.get("meshIds",[]))
    if not mids: return {"items":[],"total":0,"years":[],"next":None}
    where="a.year BETWEEN ? AND ? AND a.pmid IN (SELECT pmid FROM article_mesh WHERE mesh_id IN (SELECT unnest(?::VARCHAR[])))"
    params=[start,end,mids]
    years=db.execute("SELECT a.year,count(*) FROM articles a WHERE "+where+" GROUP BY a.year ORDER BY a.year",params).fetchall()
    cursor=data.get("cursor") or ""
    if cursor:
        if not isinstance(cursor,str) or not re.fullmatch(r"\d{4}:\d{1,10}",cursor): raise ValueError("Invalid cursor")
        y,p=map(int,cursor.split(":"))
        where+=" AND (a.year<? OR (a.year=? AND a.pmid<?))";params += [y,y,p]
    rows=db.execute("SELECT pmid,year,title,journal,doi,authors FROM articles a WHERE "+where+" ORDER BY year DESC,pmid DESC LIMIT 21",params).fetchall()
    desc,_=vocabulary(vocab_path)
    headings=headings_for(db,[r[0] for r in rows[:20]],desc)
    return {"items":[{"pmid":str(p),"year":y,"title":t,"journal":j,"doi":d,"authors":a or [],"mesh":headings.get(p,[])} for p,y,t,j,d,a in rows[:20]],
            "total":sum(c for y,c in years),"years":[{"year":y,"count":c} for y,c in years],
            "next":f"{rows[19][1]}:{rows[19][0]}" if len(rows)>20 else None}

def headings_for(db,pmids,desc):
    out={}
    for pmid,mid,label,major in db.execute("SELECT pmid,mesh_id,label,major FROM article_mesh WHERE pmid IN (SELECT unnest(?::BIGINT[])) ORDER BY pmid,mesh_id",[pmids]).fetchall():
        r=desc.get(mid)
        tree=r[2][0] if r and r[2] else ""
        out.setdefault(pmid,[]).append({"id":mid,"label":r[1] if r else label,"category":tree[:1] or "X","major":int(major)})
    return out

def evidence(db,data,catalog,vocab_path):
    """Same MeSH/phrase retrieval for graph and text. No embeddings or causal claims.
    Full lexical scan is intentional in this first pilot; use measured FTS later.
    """
    terms=data.get("terms")
    cutoff=data.get("cutoff");kind=data.get("kind");limit=data.get("limit",5)
    arm=data.get("arm");scope=data.get("scope","mesh")
    if scope not in ("text","mesh"):raise ValueError("Invalid evidence scope")
    if (not isinstance(terms,list) or not 1<=len(terms)<=3 or any(not isinstance(x,str) or len(x)>200 or not normal(x) for x in terms)
        or type(cutoff) is not int or not 1800<=cutoff<=2100 or kind not in ("pair","broad","counter")
        or type(limit) is not int or not 1<=limit<=50 or (arm is not None and (not isinstance(arm,str) or len(arm)>30))):
        raise ValueError("Invalid evidence query")
    desc,alias_map=vocabulary(vocab_path)
    predicates=[];params=[]
    for term in terms:
        norm=normal(term)
        mids=sorted(alias_map.get(norm,set())) if scope=="mesh" else []
        # Ambiguous exact synonyms are not arbitrarily resolved to one concept.
        variants=list(dict.fromkeys([norm]+[normal(desc[m][1]) for m in mids if m in desc]))[:8]
        variants=[x for x in variants if x]
        predicates.append("(pmid IN (SELECT pmid FROM article_mesh WHERE mesh_id IN (SELECT unnest(?::VARCHAR[]))) OR "
            +" OR ".join("contains(hay,?)" for _ in variants)+")")
        params += [mids]+[" "+x+" " for x in variants]
    conditions=(" OR " if kind=="broad" and not arm else " AND ").join(predicates)
    counter=" AND regexp_matches(hay, ' no effect | contradictory | not associated | inhibition | limitation | negative ')" if kind=="counter" else ""
    sql="""WITH docs AS (SELECT pmid,year,title,abstract,publication_types,
      ' '||regexp_replace(lower(coalesce(title,'')||' '||coalesce(abstract,'')),'[^\\p{L}\\p{N}]+',' ','g')||' ' AS hay
      FROM articles WHERE eligible AND year<=?)
      SELECT pmid,year,title,abstract,publication_types FROM docs WHERE ("""+conditions+")"+counter+" ORDER BY year DESC,pmid DESC LIMIT ?"
    rows=db.execute(sql,[cutoff,*params,limit]).fetchall()
    heads=headings_for(db,[r[0] for r in rows],desc)
    return {"papers":[{"pmid":str(p),"year":y,"title":t or "","abstract":a,"publication_types":ts or [],
            "mesh":[{"id":h["id"],"label":h["label"]} for h in heads.get(p,[])]} for p,y,t,a,ts in rows],
            "revision":catalog["revision"],"request":json.dumps({"source":"knowledge-engine","revision":catalog["revision"],
              "cutoff":cutoff,"kind":kind,"terms":terms,"arm":arm,"scope":scope,"ranking":("MeSH-or-normalized-phrase" if scope=="mesh" else "normalized-title/abstract-phrase-only")+"; year/PMID desc"},ensure_ascii=False)}

def neighbors(db,data,catalog,vocab_path):
    start,end=period(data,catalog)
    mid=ids([data.get("meshId")],1)[0]
    limit=data.get("limit",100)
    if type(limit) is not int or not 1<=limit<=500: raise ValueError("Neighbor limit")
    desc,_=vocabulary(vocab_path)
    rows=db.execute("""SELECT CASE WHEN a=? THEN b ELSE a END AS neighbor,sum(weight)::BIGINT w,sum(evidence)::BIGINT ev
      FROM pair_year WHERE year BETWEEN ? AND ? AND (a=? OR b=?) GROUP BY neighbor
      ORDER BY ev DESC,w DESC,neighbor LIMIT ?""",[mid,start,end,mid,mid,limit]).fetchall()
    return {"meshId":mid,"revision":catalog["revision"],"items":[{"id":i,"label":desc[i][1] if i in desc else i,"weight":w,"evidence":ev} for i,w,ev in rows]}

def overview(db,data,catalog,vocab_path):
    start,end=period(data,catalog)
    desc,_=vocabulary(vocab_path)
    # Counts are memberships; one article may contribute several descriptors/areas.
    groups={}
    for mid,w,ev in db.execute("SELECT mesh_id,sum(weight)::BIGINT,sum(evidence)::BIGINT FROM node_year WHERE year BETWEEN ? AND ? GROUP BY mesh_id",[start,end]).fetchall():
        r=desc.get(mid);area=r[2][0][:1] if r and r[2] else "X"
        g=groups.setdefault(area,{"id":area,"concepts":0,"memberships":0,"evidenceMemberships":0})
        g["concepts"]+=1;g["memberships"]+=w;g["evidenceMemberships"]+=ev
    return {"revision":catalog["revision"],"items":sorted(groups.values(),key=lambda x:-x["memberships"])}

def bridges(db,data,catalog,vocab_path):
    """A–B–C candidates from pre-cutoff bibliographic coindexing. No causal or novelty claim."""
    a,c=data.get("a"),data.get("c")
    if len(ids([a,c],2))!=2: raise ValueError("Require distinct endpoint IDs")
    cutoff=data.get("cutoff")
    limit=data.get("limit",3)
    if type(cutoff) is not int or not 1800<=cutoff<=2100 or type(limit) is not int or not 1<=limit<=12:
        raise ValueError("Invalid bridge budget")
    desc,_=vocabulary(vocab_path)
    if a not in desc or c not in desc: raise ValueError("Endpoint missing from vocabulary")
    # Specificity penalizes prolific intermediates; counts are never interpreted as probabilities.
    rows=db.execute("""WITH left_arm AS (
      SELECT CASE WHEN a=? THEN b ELSE a END mid,sum(evidence)::BIGINT ev
      FROM pair_year WHERE year<=? AND (a=? OR b=?) GROUP BY mid HAVING sum(evidence)>=2
      ), right_arm AS (
      SELECT CASE WHEN a=? THEN b ELSE a END mid,sum(evidence)::BIGINT ev
      FROM pair_year WHERE year<=? AND (a=? OR b=?) GROUP BY mid HAVING sum(evidence)>=2
      ), popularity AS (SELECT mesh_id,sum(weight)::BIGINT pubs FROM node_year WHERE year<=? GROUP BY mesh_id)
      SELECT l.mid,l.ev,r.ev,p.pubs,least(l.ev,r.ev)/ln(2+p.pubs) score
      FROM left_arm l JOIN right_arm r USING(mid) JOIN popularity p ON p.mesh_id=l.mid
      WHERE mid NOT IN (?,?) ORDER BY score DESC,mid LIMIT ?""",
      [a,cutoff,a,a,c,cutoff,c,c,cutoff,a,c,limit*10]).fetchall()
    direct=db.execute("""SELECT coalesce(sum(weight),0)::BIGINT,coalesce(sum(evidence),0)::BIGINT
      FROM pair_year WHERE year<=? AND a=? AND b=?""",[cutoff,*sorted([a,c])]).fetchone()
    def term(mid):
        r=desc[mid]
        return {"id":mid,"label":r[1],"aliases":r[3][:3]}
    def support(x,y):
        return [str(row[0]) for row in db.execute("""SELECT x.pmid FROM article_mesh x JOIN article_mesh y USING(pmid)
            WHERE x.mesh_id=? AND y.mesh_id=? AND x.eligible AND y.eligible AND x.year<=? AND y.year<=?
            ORDER BY x.year DESC,x.pmid DESC LIMIT 8""",[x,y,cutoff,cutoff]).fetchall()]
    paths=[]
    generic={"D006801","D000818","D008297","D005260"} # generic population descriptors
    for mid,l,r,pubs,score in rows:
        if mid not in desc or mid in generic:continue
        l_ids,r_ids=support(a,mid),support(mid,c)
        if min(len(l_ids),len(r_ids))<2 or len(set(l_ids+r_ids))<3:continue
        paths.append({"nodes":[term(a),term(mid),term(c)],"arms":[l_ids,r_ids],
                      "evidenceCounts":[l,r],"score":score})
        if len(paths)==limit:break
    return {"revision":catalog["revision"],"cutoff":cutoff,"directCooccurrence":direct[0],
            "directEvidence":direct[1],"plans":paths,"interpretation":"coindexed eligible documents, not verified mechanisms"}
