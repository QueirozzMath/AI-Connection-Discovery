"""Revision- and year-pinned, disk-backed BM25 + text-only LSA search.

FTS5 is contentless (no second copy of abstracts). Dense vectors are int8, memory
mapped and searched in bounded blocks. An index is served only after atomic sealing.
The index cutoff must match the query cutoff (clamped to corpus max year): this
prevents using future documents to fit IDF, SVD or BM25 statistics.
"""
from __future__ import annotations
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import resource
import shutil
import sqlite3
import sys
import time

import numpy as np
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import HashingVectorizer, TfidfTransformer, ENGLISH_STOP_WORDS
from sklearn.preprocessing import normalize
from threadpoolctl import threadpool_limits

from .store import connect, digest, metadata
from .queries import normal, vocabulary, headings_for

INDEX_VERSION = '1'
FEATURES = 2**16
DIM = 64
SAMPLE = 20000
BATCH = 4096
CANDIDATES = 100
SEED = 73
BLOCK = 8192
SQL_WINDOW = 32768  # sorted PMID-only boundaries; avoid a million-row text join/sort
THREADS = max(1,min(2,int(os.getenv("SKE_THREADS","2"))))

class IndexUnavailable(RuntimeError):
    pass


def vectorizer():
    return HashingVectorizer(n_features=FEATURES, alternate_sign=False, norm=None,
                             dtype=np.float32, stop_words='english', ngram_range=(1,1))


def tfidf(x, idf):
    # Same sublinear TF-IDF used by training, and L2 normalization before projection.
    x.data = 1 + np.log(x.data)
    x.data *= idf[x.indices]
    return normalize(x, copy=False)


def text_of(title, abstract):
    # Bounded title + abstract per encoder input; FTS indexes complete text.
    return (title or '')[:1000] + ' ' + (abstract or '')[:16000]


def rss_mib():
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1024**2 if sys.platform=='darwin' else 1024), 1)


def index_path(root, catalog, cutoff):
    if type(cutoff) is not int or not 1800 <= cutoff <= 2100:
        raise ValueError('Invalid cutoff')
    revision = catalog['revision']
    if not re.fullmatch(r'[a-f0-9]{64}', revision):
        raise ValueError('Invalid catalog revision')
    return Path(root)/'search'/revision/str(min(cutoff,catalog['end']))


def disk_guard(root, budget):
    # Pre-batch estimate, not a filesystem quota. Keep an extra 2 GiB free.
    used=sum(p.stat().st_size for p in root.rglob('*') if p.is_file())
    reserve=float(os.getenv('SKE_INDEX_FREE_RESERVE_GIB','2'))
    headroom=float(os.getenv('SKE_INDEX_HEADROOM_GIB','0.25'))
    if not np.isfinite(reserve) or not np.isfinite(headroom) or reserve<2 or headroom<.25:
        raise ValueError('Invalid index disk reserve')
    if used + headroom*1024**3 > budget*1024**3 or shutil.disk_usage(root).free < (reserve+headroom)*1024**3:
        raise RuntimeError('Index disk safety threshold; move data to SSD or raise budget')


def open_fts(path, readonly=False):
    db = sqlite3.connect(path.resolve().as_uri()+'?mode=ro&immutable=1',uri=True) if readonly else sqlite3.connect(path)
    db.execute('PRAGMA cache_size=-65536')
    db.execute('PRAGMA temp_store=FILE')
    if not readonly:
        db.execute('PRAGMA journal_mode=WAL')
        db.execute('PRAGMA synchronous=FULL')
        db.execute('PRAGMA wal_autocheckpoint=1000')
        db.execute("CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(title, body, content='', tokenize='unicode61 remove_diacritics 0')")
        db.execute('CREATE TABLE IF NOT EXISTS mesh_postings(mesh_id TEXT, pmid INTEGER, PRIMARY KEY(mesh_id,pmid)) WITHOUT ROWID')
        db.execute('CREATE TABLE IF NOT EXISTS progress(id INTEGER PRIMARY KEY CHECK(id=1), written INTEGER, last_pmid INTEGER)')
        db.execute('INSERT OR IGNORE INTO progress VALUES (1,0,0)')
        db.commit()
    return db


def train_model(db, cutoff, dim, sample):
    rows=db.execute('''SELECT substr(a.title,1,1000),substr(a.abstract,1,16000) FROM articles a JOIN
        (SELECT pmid FROM articles WHERE eligible AND year<=? ORDER BY hash(pmid,?),pmid LIMIT ?) s USING(pmid)
        ORDER BY a.pmid''',[cutoff,SEED,sample]).fetchall()
    if len(rows)<2:
        raise ValueError('At least two eligible articles required for semantic indexing')
    x=vectorizer().transform(text_of(t,a) for t,a in rows)
    transformer=TfidfTransformer(sublinear_tf=True)
    weighted=transformer.fit_transform(x)
    dim=min(dim, len(rows)-1)
    svd=TruncatedSVD(n_components=dim, n_iter=3, random_state=SEED)
    with threadpool_limits(limits=THREADS):
        svd.fit(weighted)
    return transformer.idf_.astype(np.float32), svd.components_.astype(np.float32), len(rows), float(svd.explained_variance_ratio_.sum())


def encode(texts, idf, components):
    x=tfidf(vectorizer().transform(texts),idf)
    with threadpool_limits(limits=THREADS):
        z=x @ components.T
    return normalize(z,copy=False)


def seal_json(path,obj):
    stage=path.with_suffix('.tmp')
    stage.write_text(json.dumps(obj,indent=2,ensure_ascii=False)+'\n')
    stage.replace(path)


def build(root, db, catalog, cutoff, *, batch=BATCH, dim=DIM, sample=SAMPLE, disk_budget=15, max_batches=None):
    root=Path(root)
    final=index_path(root,catalog,cutoff)
    final.parent.mkdir(parents=True,exist_ok=True)
    # Linux / macOS advisory lock: exactly one writer per revision/cutoff.
    with final.with_suffix('.lock').open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError as e:raise RuntimeError('Another index builder holds this revision/cutoff') from e
        return _build(root,db,catalog,cutoff,batch=batch,dim=dim,sample=sample,disk_budget=disk_budget,max_batches=max_batches)


def _build(root, db, catalog, cutoff, *, batch, dim, sample, disk_budget, max_batches):
    """Resume an interrupted build against the same immutable catalog revision.

    A transaction records each chunk only after its vector/PMID slices have been
    flushed. A crash before SQLite commit overwrites the same slices on restart.
    Do not run ingestion or another index writer concurrently on this root.
    """
    if not (1<=batch<=8192 and 2<=dim<=128 and 2<=sample<=30000 and disk_budget>=1):
        raise ValueError('Invalid index resource limits')
    final=index_path(root,catalog,cutoff); cutoff=int(final.name)
    if final.exists():
        with SearchIndex(final,catalog,cutoff) as idx: return idx.manifest
    disk_guard(root,disk_budget)
    stage=final.with_name(final.name+'.building');stage.mkdir(parents=True,exist_ok=True)
    total=db.execute('SELECT count(*) FROM articles WHERE eligible AND year<=?',[cutoff]).fetchone()[0]
    if total<2: raise ValueError('Not enough eligible articles at cutoff')
    config={'version':INDEX_VERSION,'revision':catalog['revision'],'cutoff':cutoff,'documents':total,
            'requestedDimension':dim,'requestedSample':sample,'features':FEATURES,'seed':SEED}
    cfg=stage/'config.json';model=stage/'model.npz'
    at=time.monotonic()
    if cfg.exists():
        saved=json.loads(cfg.read_text())
        if any(saved.get(k)!=v for k,v in config.items()): raise ValueError('Resume configuration changed; preserve or remove staging directory explicitly')
        config=saved
    else:
        # A previous interrupted training has no committed rows; replace only unsealed stage files.
        if (stage/'fts.sqlite').exists(): raise ValueError('Incomplete build metadata')
        idf,components,trained,variance=train_model(db,cutoff,dim,sample)
        config.update(dimension=int(components.shape[0]),trainingDocuments=trained,explainedVariance=variance)
        np.savez(model,idf=idf,components=components)
        for name,dtype,shape in [('pmids.npy',np.int64,(total,)),('vectors.npy',np.int8,(total,components.shape[0]))]:
            arr=np.lib.format.open_memmap(stage/name,mode='w+',dtype=dtype,shape=shape);arr.flush();del arr
        seal_json(cfg,config)
        print(json.dumps({'stage':'training','documents':trained,'dimension':components.shape[0],'seconds':round(time.monotonic()-at,2),'peakRssMiB':rss_mib()}),flush=True)
    with np.load(model,allow_pickle=False) as npz:
        idf=npz['idf'];components=npz['components']
    ids=np.load(stage/'pmids.npy',mmap_mode='r+',allow_pickle=False)
    vectors=np.load(stage/'vectors.npy',mmap_mode='r+',allow_pickle=False)
    fts=open_fts(stage/'fts.sqlite')
    try:
        written,last=fts.execute('SELECT written,last_pmid FROM progress WHERE id=1').fetchone()
        if not 0<=written<=total: raise RuntimeError('Invalid build checkpoint')
        if written and int(ids[written-1])!=last: raise RuntimeError('Checkpoint vector mismatch')
        # Keyset pagination avoids an in-RAM array of ALL eligible PMIDs.
        # Resume verifies the committed prefix against the pinned catalog.
        if written and db.execute('SELECT count(*) FROM articles WHERE eligible AND year<=? AND pmid<=?',
                                  [cutoff,last]).fetchone()[0]!=written:
            raise RuntimeError('Catalog prefix changed since checkpoint')
        chunks=0
        while written<total:
            window=np.asarray(db.execute('''SELECT pmid FROM articles WHERE eligible AND year<=? AND pmid>?
                ORDER BY pmid LIMIT ?''',[cutoff,last,SQL_WINDOW]).fetchnumpy()['pmid'],dtype=np.int64)
            if not len(window) or len(window)>total-written or np.any(window[1:]<=window[:-1]):
                raise RuntimeError('Duplicate or invalid PMID window')
            low=int(window[0]);high=int(window[-1])
            cursor=db.execute('''SELECT a.pmid,a.title,a.abstract,coalesce(m.mesh,'') FROM articles a
              LEFT JOIN (SELECT pmid,string_agg(mesh_id,' ' ORDER BY mesh_id) mesh FROM article_mesh
                 WHERE eligible AND year<=? AND pmid BETWEEN ? AND ? GROUP BY pmid) m USING(pmid)
              WHERE a.eligible AND a.year<=? AND a.pmid BETWEEN ? AND ? ORDER BY a.pmid''',[cutoff,low,high,cutoff,low,high])
            before=written
            while rows:=cursor.fetchmany(batch):
                disk_guard(root,disk_budget)
                end=written+len(rows)
                new_ids=np.asarray([r[0] for r in rows],dtype=np.int64)
                if new_ids[0]<=last or end>total or not np.array_equal(new_ids,window[written-before:end-before]):
                    raise RuntimeError('Duplicate or invalid PMID ordering')
                encoded=encode((text_of(t,a) for _,t,a,_ in rows),idf,components)
                ids[written:end]=new_ids
                vectors[written:end]=np.rint(np.clip(encoded,-1,1)*127).astype(np.int8)
                ids.flush();vectors.flush()
                # fsync protects the checkpoint against host crashes, not just process cancellation.
                for name in ('pmids.npy','vectors.npy'):
                    with (stage/name).open('rb') as f: os.fsync(f.fileno())
                last=int(new_ids[-1]);written=end
                with fts:
                    fts.executemany('INSERT INTO docs(rowid,title,body) VALUES (?,?,?)',((p,t,a) for p,t,a,_ in rows))
                    fts.executemany('INSERT INTO mesh_postings VALUES (?,?)',((m,p) for p,_,_,mesh in rows for m in mesh.split()))
                    fts.execute('UPDATE progress SET written=?,last_pmid=? WHERE id=1',(written,last))
                chunks+=1
                if chunks%8==0 or written==total:
                    print(json.dumps({'stage':'index','documents':written,'total':total,'seconds':round(time.monotonic()-at,2),'peakRssMiB':rss_mib()}),flush=True)
                if max_batches is not None and chunks>=max_batches and written<total:
                    return {'status':'partial','written':written,'total':total}
            if written-before!=len(window):raise RuntimeError('Index cursor/window mismatch')
        if written!=total or fts.execute('SELECT count(*) FROM docs').fetchone()[0]!=total:
            raise RuntimeError('FTS/document count mismatch')
        fts.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        fts.execute('PRAGMA journal_mode=DELETE')
    finally:
        fts.close();del ids,vectors
    manifest={**config,'encoder':'hashed unigram TF-IDF + randomized truncated SVD (text only)',
              'vectorDtype':'int8','quantization':'rounded L2-normalized vectors * 127',
              'lexical':'SQLite FTS5 BM25 (contentless text-only; separate MeSH postings for anchored evidence)',
              'files':{},'buildSessionSeconds':round(time.monotonic()-at,2),'peakRssMiB':rss_mib()}
    for name in ('fts.sqlite','model.npz','pmids.npy','vectors.npy'):
        p=stage/name;manifest['files'][name]={'bytes':p.stat().st_size,'sha256':digest(p)}
    seal_json(stage/'manifest.json',manifest)
    stage.replace(final)
    return manifest


def quoted(term):
    norm=normal(term)
    if not norm: raise ValueError('Empty search term')
    return '"'+norm.replace('"','""')+'"'


def lexical_expression(query):
    terms=list(dict.fromkeys(t for t in normal(query).split() if t not in ENGLISH_STOP_WORDS))[:24]
    if not terms: terms=normal(query).split()[:24]
    if not terms: raise ValueError('Empty query')
    return '{title body}: ('+' OR '.join(quoted(t) for t in terms)+')'


def evidence_expression(data,vocab):
    terms,kind,arm,limit=data.get('terms'),data.get('kind'),data.get('arm'),data.get('limit',5)
    scope=data.get('scope','mesh')
    if scope not in ('text','mesh'):raise ValueError('Invalid evidence scope')
    if (not isinstance(terms,list) or not 1<=len(terms)<=3 or any(not isinstance(t,str) or len(t)>200 or not normal(t) for t in terms)
        or kind not in ('pair','broad','counter') or type(limit) is not int or not 1<=limit<=50
        or (arm is not None and (not isinstance(arm,str) or len(arm)>30))):
        raise ValueError('Invalid evidence query')
    desc,aliases=vocabulary(vocab);groups=[];semantic=[]
    for term in terms:
        norm=normal(term);mids=sorted(aliases.get(norm,set())) if scope=='mesh' else []
        variants=list(dict.fromkeys([norm]+[normal(desc[m][1]) for m in mids if m in desc]))[:8]
        text_expr='{title body}: ('+' OR '.join(quoted(t) for t in variants if t)+')'
        groups.append((text_expr,mids))
        semantic.append(' '.join(desc[m][1] for m in mids[:8]) if mids else norm)
    counter='{title body}: ('+' OR '.join(quoted(x) for x in ['no effect','contradictory','not associated','inhibition','limitation','negative'])+')' if kind=='counter' else None
    return groups,('UNION' if kind=='broad' and not arm else 'INTERSECT'),counter,' '.join(semantic),limit



def rrf(*rankings):
    scores={}
    for rank in rankings:
        for i,p in enumerate(rank): scores[p]=scores.get(p,0.)+1/(60+i+1)
    return sorted(scores,key=lambda p:(-scores[p],p))


class SearchIndex:
    def __init__(self,path,catalog,cutoff):
        path=Path(path);self.path=path
        try:
            self.manifest=json.loads((path/'manifest.json').read_text())
        except (OSError,ValueError) as e: raise IndexUnavailable('No sealed index at requested revision and cutoff') from e
        m=self.manifest
        if (m.get('version')!=INDEX_VERSION or m.get('revision')!=catalog['revision'] or m.get('cutoff')!=min(cutoff,catalog['end']) or m.get('features')!=FEATURES):
            raise IndexUnavailable('Index revision/cutoff/model mismatch')
        try:
            for name in ('fts.sqlite','model.npz','pmids.npy','vectors.npy'):
                if (path/name).stat().st_size!=m['files'][name]['bytes']: raise ValueError('Invalid sealed file size')
            with np.load(path/'model.npz',allow_pickle=False) as model:
                self.idf=model['idf'];self.components=model['components']
            self.ids=np.load(path/'pmids.npy',mmap_mode='r',allow_pickle=False)
            self.vectors=np.load(path/'vectors.npy',mmap_mode='r',allow_pickle=False)
            n=m['documents'];dim=m['dimension']
            if self.ids.shape!=(n,) or self.vectors.shape!=(n,dim) or self.vectors.dtype!=np.int8 or self.components.shape!=(dim,FEATURES) or self.idf.shape!=(FEATURES,):
                raise ValueError('Invalid index shape')
            self.fts=open_fts(path/'fts.sqlite',readonly=True)
        except (OSError,ValueError,KeyError,sqlite3.Error) as e: raise IndexUnavailable('Invalid sealed index') from e
    def close(self):
        self.fts.close()
    def __enter__(self): return self
    def __exit__(self,*args): self.close()
    def lexical(self,expression,limit):
        # BM25 scores are negative in SQLite; lower is better. Deterministic PMID tie-break.
        return [r[0] for r in self.fts.execute('SELECT rowid FROM docs WHERE docs MATCH ? ORDER BY bm25(docs,2.0,1.0),rowid LIMIT ?', (expression,limit))]
    def query_vector(self,query):
        return encode([query],self.idf,self.components)[0]
    def _scores(self,vectors,query):
        z=vectors.astype(np.float32)
        norms=np.linalg.norm(z,axis=1)
        return (z @ query)/np.maximum(norms,1e-12)
    def semantic(self,query,limit,restrict=None):
        q=self.query_vector(query)
        if not np.any(q): return []
        if restrict is not None:
            requested=np.asarray(sorted(set(restrict)),dtype=np.int64)
            if not len(requested): return []
            ix=np.searchsorted(self.ids,requested)
            mask=ix<len(self.ids);requested=requested[mask];ix=ix[mask]
            ix=ix[self.ids[ix]==requested]
            with threadpool_limits(limits=THREADS):
                scores=self._scores(self.vectors[ix],q)
            return [int(self.ids[ix[i]]) for i in np.lexsort((self.ids[ix],-scores))[:limit] if scores[i]>0]
        best=[]
        with threadpool_limits(limits=THREADS):
            for start in range(0,len(self.ids),BLOCK):
                slice_ids=self.ids[start:start+BLOCK];scores=self._scores(self.vectors[start:start+BLOCK],q)
                order=np.lexsort((slice_ids,-scores))[:limit]
                best.extend((float(scores[i]),int(slice_ids[i])) for i in order if scores[i]>0)
                best=sorted(best,key=lambda s:(-s[0],s[1]))[:limit]
        return [p for _,p in best]
    def search(self,query,mode,limit):
        if mode not in ('lexical','semantic','hybrid') or not isinstance(query,str) or not 1<=len(query)<=500 or not normal(query) or type(limit) is not int or not 1<=limit<=50:
            raise ValueError('Invalid search')
        lex=self.lexical(lexical_expression(query),CANDIDATES) if mode!='semantic' else []
        sem=self.semantic(query,CANDIDATES) if mode!='lexical' else []
        return (rrf(lex,sem) if mode=='hybrid' else lex or sem)[:limit]
    def anchored(self,data,vocab,mode):
        groups,combine,counter,query,limit=evidence_expression(data,vocab)
        if mode not in ('lexical','hybrid'):raise ValueError('Invalid evidence mode')
        budget=CANDIDATES if mode=='hybrid' else limit
        # For text-only conditions, compose one FTS expression instead of intersecting
        # potentially huge posting lists via correlated SQL subqueries.
        if data.get('scope','mesh')=='text':
            op=' OR ' if combine=='UNION' else ' AND '
            expr='('+op.join('('+expr+')' for expr,_ in groups)+')'
            if counter:expr+=' AND ('+counter+')'
            lex=[r[0] for r in self.fts.execute(
                'SELECT rowid FROM docs WHERE docs MATCH ? ORDER BY bm25(docs,2.0,1.0),rowid LIMIT ?',(expr,budget))]
            return rrf(lex,self.semantic(query,CANDIDATES,restrict=lex))[:limit] if mode=='hybrid' else lex
        ctes=[];params=[]
        for i,(expr,mids) in enumerate(groups):
            sql='SELECT rowid AS pmid FROM docs WHERE docs MATCH ?';params.append(expr)
            if mids:
                sql+=' UNION SELECT pmid FROM mesh_postings WHERE mesh_id IN ('+','.join('?' for _ in mids)+')';params.extend(mids)
            ctes.append(f'g{i} AS ({sql})')
        matched=(' '+combine+' ').join(f'SELECT pmid FROM g{i}' for i in range(len(groups)))
        ctes.append('matched AS ('+matched+')')
        if counter:
            ctes.append('filtered AS (SELECT pmid FROM matched INTERSECT SELECT rowid FROM docs WHERE docs MATCH ?)');params.append(counter)
        else:ctes.append('filtered AS (SELECT pmid FROM matched)')
        prefix='WITH '+','.join(ctes)+' '
        text_expr=' OR '.join('('+expr+')' for expr,_ in groups)
        # Textual BM25 never uses MeSH features. Documents with only MeSH matches
        # are filled deterministically after text-matching documents.
        lex=[r[0] for r in self.fts.execute(prefix+'SELECT rowid FROM docs WHERE docs MATCH ? AND rowid IN (SELECT pmid FROM filtered) ORDER BY bm25(docs,2.0,1.0),rowid LIMIT ?',(*params,text_expr,budget))]
        if len(lex)<budget:
            excluded=' AND pmid NOT IN ('+','.join('?' for _ in lex)+')' if lex else ''
            lex += [r[0] for r in self.fts.execute(prefix+'SELECT pmid FROM filtered WHERE 1=1'+excluded+' ORDER BY pmid DESC LIMIT ?',(*params,*lex,budget-len(lex)))]
        if mode=='hybrid':
            # Semantic re-ranking only within strict lexical/MeSH intersection.
            sem=self.semantic(query,CANDIDATES,restrict=lex)
            return rrf(lex,sem)[:limit]
        return lex



def load_papers(db, pmids, vocab, cutoff):
    if not pmids:return []
    desc,_=vocabulary(vocab)
    rows=db.execute('''SELECT pmid,year,title,abstract,publication_types FROM articles
        WHERE eligible AND year<=? AND pmid IN (SELECT unnest(?::BIGINT[]))''',[cutoff,pmids]).fetchall()
    heads=headings_for(db,[r[0] for r in rows],desc)
    found={p:{'pmid':str(p),'year':y,'title':t or '', 'abstract':a,'publication_types':ts or [],
              'mesh':[{'id':h['id'],'label':h['label']} for h in heads.get(p,[])]} for p,y,t,a,ts in rows}
    if set(found)!=set(pmids): raise IndexUnavailable('Indexed PMID absent or ineligible in pinned catalog')
    return [found[p] for p in pmids]


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root',type=Path,default=Path('pipeline/data/knowledge-engine'))
    p.add_argument('--cutoff',type=int)
    p.add_argument('--batch-size',type=int,default=BATCH)
    p.add_argument('--dimension',type=int,default=DIM)
    p.add_argument('--sample',type=int,default=SAMPLE)
    p.add_argument('--disk-budget-gb',type=float,default=15)
    p.add_argument('--max-batches',type=int,help='Stop safely after this many chunks (use same args to resume)')
    args=p.parse_args()
    if args.max_batches is not None and args.max_batches<1: p.error('Positive batch limit required')
    with connect(args.root,readonly=True) as db:
        cat=metadata(db)
        result=build(args.root,db,cat,args.cutoff if args.cutoff is not None else cat['end'],batch=args.batch_size,
              dim=args.dimension,sample=args.sample,disk_budget=args.disk_budget_gb,max_batches=args.max_batches)
    print(json.dumps(result,indent=2),flush=True)

if __name__=='__main__':main()
