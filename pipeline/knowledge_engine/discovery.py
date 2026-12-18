"""Bounded, revision-pinned literature-based discovery over the actual corpus graph.
Coindexing, absence and prioritization are not causal, novelty or probability claims.
"""
from __future__ import annotations
import math
from collections import defaultdict
from .queries import vocabulary, normal, ids

VERSION='beam-npmi-support-v1'
MIN_SUPPORT=2
FANOUT=12
BEAM=32
MAX_SHORTLIST=24
MAX_HOPS=4
GENERIC=set('humans|animals|male|female|adult|aged|mice|rats|child|adolescent|infant|young adult|middle aged|time factors|risk factors|treatment outcome|follow-up studies|retrospective studies|prospective studies|cohort studies|case-control studies|cross-sectional studies|proteins|cells|dna|rna|gene expression'.split('|'))

class RevisionMismatch(RuntimeError):pass


def cutoff_for(data,cat):
    cutoff=data.get('cutoff')
    if type(cutoff) is not int or not 1800<=cutoff<=cat['end']:
        raise ValueError('Cutoff outside catalog years')
    revision=data.get('revision')
    if revision is not None and revision!=cat['revision']:
        raise RevisionMismatch('Catalog revision changed; rediscover paths')
    return cutoff


def term(mid,desc):
    r=desc[mid]
    return {'id':mid,'label':r[1],'aliases':r[3][:3]}


def stats(db,cutoff):
    return {m:int(e) for m,e in db.execute('SELECT mesh_id,sum(evidence)::BIGINT FROM node_year WHERE year<=? GROUP BY mesh_id HAVING sum(evidence)>0',[cutoff]).fetchall()}


def concepts(db,data,cat,vocab):
    cutoff=cutoff_for(data,cat);q=data.get('query');limit=data.get('limit',20)
    if not isinstance(q,str) or not 1<=len(q)<=200 or not normal(q) or type(limit) is not int or not 1<=limit<=30:raise ValueError('Invalid concept search')
    desc,aliases=vocabulary(vocab);norm=normal(q);counts=stats(db,cutoff)
    exact=aliases.get(norm,set());rows=[]
    for mid in counts:
        if mid not in desc:continue
        label=normal(desc[mid][1]);priority=0 if mid.lower()==norm or label==norm else 1 if mid in exact else 2 if label.startswith(norm) else 3 if norm in label else 4 if any(norm in normal(s) for s in desc[mid][3]) else 5
        if priority<5:rows.append((priority,-counts[mid],mid))
    rows.sort()
    return {'revision':cat['revision'],'cutoff':cutoff,'items':[{**term(m,desc),'evidenceArticles':counts[m]} for _,_,m in rows[:limit]]}


def edge_metrics(e,n_a,n_b,total):
    if e<MIN_SUPPORT or not e<=min(n_a,n_b) or max(n_a,n_b)>total or total<=0:raise ValueError('Inconsistent edge counts')
    p=e/total
    npmi=0. if p>=1 else max(-1.,min(1.,math.log(e*total/(n_a*n_b))/-math.log(p)))
    reliability=1-math.exp(-e/6)
    return {'support':int(e),'npmi':npmi,'reliability':reliability,'edgeScore':.7*reliability+.3*max(0.,npmi)}


def path_score(edges):
    # Bottleneck retains well-supported paths; a modest length penalty favors parsimonious alternatives.
    s=[e['edgeScore'] for e in edges]
    return (.65*min(s)+.35*sum(s)/len(s))*.90**max(0,len(s)-2)


def direct_counts(db,a,cutoff):
    return {m:int(w) for m,w in db.execute('''SELECT CASE WHEN a=? THEN b ELSE a END AS mid,sum(weight)::BIGINT
      FROM pair_year WHERE year<=? AND (a=? OR b=?) GROUP BY mid''',[a,cutoff,a,a]).fetchall()}


def neighborhood(db,frontier,cutoff,total,counts,allowed,target=None):
    # SQL ranks on the same per-edge score before materializing only bounded fanout.
    # `allowed` is a list of informative non-hub nodes, plus the fixed target if supplied.
    if not frontier:return {}
    rows=db.execute('''WITH directed AS (
      SELECT a src,b dst,sum(evidence)::BIGINT ev FROM pair_year WHERE year<=? AND a IN (SELECT unnest(?::VARCHAR[])) AND b IN (SELECT unnest(?::VARCHAR[])) GROUP BY a,b HAVING sum(evidence)>=2
      UNION ALL
      SELECT b src,a dst,sum(evidence)::BIGINT ev FROM pair_year WHERE year<=? AND b IN (SELECT unnest(?::VARCHAR[])) AND a IN (SELECT unnest(?::VARCHAR[])) GROUP BY a,b HAVING sum(evidence)>=2),
      counts AS (SELECT mesh_id,sum(evidence)::BIGINT n FROM node_year WHERE year<=? GROUP BY mesh_id HAVING sum(evidence)>0),
      scored AS (SELECT d.src,d.dst,d.ev,0.7*(1-exp(-d.ev/6.0))+0.3*greatest(0,least(1,CASE WHEN d.ev>=? THEN 0 ELSE ln(d.ev*?::DOUBLE/(x.n::DOUBLE*y.n))/-ln(d.ev/?::DOUBLE) END)) AS score
      FROM directed d JOIN counts x ON x.mesh_id=d.src JOIN counts y ON y.mesh_id=d.dst),
      ranked AS (SELECT *,row_number() OVER (PARTITION BY src ORDER BY score DESC,ev DESC,dst) AS r FROM scored)
      SELECT src,dst,ev FROM ranked WHERE r<=? OR dst=? ORDER BY src,r''',
      [cutoff,frontier,allowed,cutoff,frontier,allowed,cutoff,total,total,total,FANOUT,target or '']).fetchall()
    out=defaultdict(list)
    for src,dst,e in rows:out[src].append((dst,edge_metrics(e,counts[src],counts[dst],total)))
    return out


def edge_support(db,paths,cutoff):
    edges=sorted({tuple(sorted((x,y))) for p in paths for x,y in zip(p,p[1:])})
    if not edges:return {}
    # Fetch at most eight real eligible PMIDs per edge; rank in SQL, never return all postings.
    rows=db.execute('''WITH wanted AS (SELECT unnest(?::VARCHAR[]) a,unnest(?::VARCHAR[]) b),
      ranked AS (SELECT w.a,w.b,x.pmid,row_number() OVER(PARTITION BY w.a,w.b ORDER BY x.year DESC,x.pmid DESC) r
        FROM wanted w JOIN article_mesh x ON x.mesh_id=w.a JOIN article_mesh y ON y.pmid=x.pmid AND y.mesh_id=w.b
        WHERE x.eligible AND y.eligible AND x.year<=? AND y.year<=?)
      SELECT a,b,pmid FROM ranked WHERE r<=8 ORDER BY a,b,r''',[[a for a,b in edges],[b for a,b in edges],cutoff,cutoff]).fetchall()
    out=defaultdict(list)
    for a,b,p in rows:out[(a,b)].append(str(p))
    return out


def plan_for(nodes,edges,support,desc):
    arms=[support.get(tuple(sorted((x,y))),[]) for x,y in zip(nodes,nodes[1:])]
    if any(len(set(arm))<2 for arm in arms) or len({x for arm in arms for x in arm})<len(arms)+1:return None
    return {'nodes':[term(m,desc) for m in nodes],'arms':arms,'edgeMetrics':edges,'score':round(path_score(edges),6),
            'distinctPmids':len({x for arm in arms for x in arm}),'hops':len(arms)}


def allowed_nodes(desc,counts):
    values=sorted(counts.values());p90=values[max(0,math.ceil(.9*len(values))-1)] if values else 0
    # For small toy graphs the percentile is unstable; generic exclusions still apply.
    allowed={m for m,n in counts.items() if m in desc and desc[m][1].lower() not in GENERIC and (len(values)<100 or n<p90)}
    return allowed,p90


def discover(db,data,cat,vocab):
    cutoff=cutoff_for(data,cat);a=data.get('a');c=data.get('c');limit=data.get('limit',8);hops=data.get('maxHops',4);novel=data.get('novelOnly',True)
    if len(ids([a]+([c] if c is not None else []),2))!=(2 if c is not None else 1) or type(limit) is not int or not 1<=limit<=10 or type(hops) is not int or not 2<=hops<=MAX_HOPS or type(novel) is not bool:
        raise ValueError('Invalid discovery request')
    desc,_=vocabulary(vocab);counts=stats(db,cutoff);total=db.execute('SELECT count(*) FROM articles WHERE eligible AND year<=?',[cutoff]).fetchone()[0]
    if a not in desc or (c is not None and c not in desc):raise ValueError('Unknown descriptor')
    allowed,p90=allowed_nodes(desc,counts);direct=direct_counts(db,a,cutoff)
    result={'revision':cat['revision'],'cutoff':cutoff,'method':VERSION,'anchor':term(a,desc),'target':term(c,desc) if c else None,
            'novelOnly':novel,'eligibleCorpus':total,'partialCorpus':not cat['baselineComplete'],'hubThreshold':p90,
            'limits':{'maxHops':hops,'fanout':FANOUT,'beam':BEAM,'shortlist':MAX_SHORTLIST,'minSupport':MIN_SUPPORT},
            'candidates':[],'status':'ok','directCooccurrence':direct.get(c,0) if c else None,
            'interpretation':'Bounded search over current-record coindexing before cutoff; absence is specific to this corpus, not scientific novelty.'}
    if a not in counts or (c and c not in counts) or total==0:result['status']='no-eligible-endpoint';return result
    if c and novel and direct.get(c,0)>0:result['status']='directly-observed-in-corpus';return result
    # A and C may be deliberately selected hubs; hubs cannot be intermediate nodes.
    destinations=sorted(allowed|({c} if c else set()))
    frontier=[((a,),[])];complete=[];expanded=0
    for depth in range(1,hops+1):
        adj=neighborhood(db,sorted({p[-1] for p,_ in frontier}),cutoff,total,counts,destinations,c)
        next_paths=[]
        for path,edges in frontier:
            for dst,metrics in adj.get(path[-1],[]):
                if dst in path:continue
                if dst==c and depth<2:continue
                item=(path+(dst,),edges+[metrics]);expanded+=1
                if depth>=2 and (c is None or dst==c) and (not novel or direct.get(dst,0)==0):complete.append(item)
                if dst!=c and dst in allowed:next_paths.append(item)
        # Beam diversity: at most two prefixes per endpoint; deterministic, bounded, not exhaustive.
        next_paths.sort(key=lambda item:(-path_score(item[1]),item[0]));seen=defaultdict(int);frontier=[]
        for p,e in next_paths:
            if seen[p[-1]]>=2:continue
            seen[p[-1]]+=1;frontier.append((p,e))
            if len(frontier)>=BEAM:break
        if not frontier:break
    complete.sort(key=lambda item:(-path_score(item[1]),item[0]));short=[];seen=defaultdict(int)
    # Prefer evaluating different endpoints; only then second/third path for the same endpoint.
    for cap in (1,3):
        for p,e in complete:
            if len(short)>=MAX_SHORTLIST:break
            if seen[p[-1]]>=cap or any(pr==p for pr,_ in short):continue
            short.append((p,e));seen[p[-1]]+=1
        if len(short)>=MAX_SHORTLIST:break
    support=edge_support(db,[p for p,_ in short],cutoff);by_target=defaultdict(list)
    for p,e in short:
        plan=plan_for(p,e,support,desc)
        if plan:by_target[p[-1]].append(plan)
    for dst,plans in by_target.items():
        plans.sort(key=lambda p:(-p['score'],[n['id'] for n in p['nodes']]))
        result['candidates'].append({'target':term(dst,desc),'directCooccurrence':direct.get(dst,0),'score':plans[0]['score'],'plans':plans[:3]})
    result['candidates'].sort(key=lambda p:(-p['score'],p['target']['id']));result['candidates']=result['candidates'][:limit]
    result['expandedPaths']=expanded;result['shortlistedPaths']=len(short)
    if not result['candidates']:result['status']='no-eligible-path-in-bounded-search'
    return result


def validate_plan(db,data,cat,vocab):
    cutoff=cutoff_for(data,cat);path=data.get('path');novel=data.get('novelOnly',True)
    if not isinstance(path,list) or not 3<=len(path)<=5 or len(ids(path,5))!=len(path) or type(novel) is not bool or data.get('revision')!=cat['revision']:
        raise ValueError('Invalid anchored plan')
    desc,_=vocabulary(vocab);counts=stats(db,cutoff);allowed,_=allowed_nodes(desc,counts)
    if any(m not in desc or m not in counts for m in path) or any(m not in allowed for m in path[1:-1]):raise ValueError('Invalid endpoint or intermediate')
    direct=direct_counts(db,path[0],cutoff).get(path[-1],0)
    if novel and direct>0:raise ValueError('Direct pair already observed in pinned corpus')
    total=db.execute('SELECT count(*) FROM articles WHERE eligible AND year<=?',[cutoff]).fetchone()[0]
    metrics=[]
    for x,y in zip(path,path[1:]):
        ev=db.execute('SELECT coalesce(sum(evidence),0)::BIGINT FROM pair_year WHERE year<=? AND a=? AND b=?',[cutoff,*sorted((x,y))]).fetchone()[0]
        metrics.append(edge_metrics(ev,counts[x],counts[y],total))
    plan=plan_for(path,metrics,edge_support(db,[path],cutoff),desc)
    if not plan:raise ValueError('Insufficient bibliographic floor')
    return {'revision':cat['revision'],'cutoff':cutoff,'method':VERSION,'directCooccurrence':direct,'partialCorpus':not cat['baselineComplete'],'plan':plan}
