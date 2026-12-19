"""Use explicit retrieval profiles; graph and text agents share one such profile."""
import json
import os
from pathlib import Path
from .queries import evidence as scan_evidence
from .search_index import IndexUnavailable, SearchIndex, index_path, load_papers


class Retrieval:
    def __init__(self,root,db,catalog,vocab):
        self.root=Path(root);self.db=db;self.catalog=catalog;self.vocab=vocab
        self.active=None
    def index(self,cutoff,required):
        path=index_path(self.root,self.catalog,cutoff)
        if self.active is not None and self.active.path==path:return self.active
        if self.active is not None:self.active.close();self.active=None
        if not path.exists():
            if required:raise IndexUnavailable('Build a sealed index for this revision and cutoff')
            return None
        # A corrupt existing index is an error, never silently hidden by a scan.
        self.active=SearchIndex(path,self.catalog,cutoff)
        return self.active
    def close(self):
        if self.active is not None:self.active.close();self.active=None
    def evidence(self,data):
        cutoff=data.get('cutoff');mode=data.get('retrieval',os.getenv('SKE_EVIDENCE_MODE','auto'));scope=data.get('scope','mesh')
        if scope not in ('text','mesh'):raise ValueError('Invalid evidence scope')
        if type(cutoff) is not int or not 1800<=cutoff<=2100 or mode not in ('auto','scan','lexical','hybrid'):
            raise ValueError('Invalid retrieval profile')
        idx=None if mode=='scan' else self.index(cutoff,required=mode!='auto')
        if idx is None:
            result=scan_evidence(self.db,data,self.catalog,self.vocab)
            profile=f"scan:{self.catalog['revision']}:{cutoff}:{scope}"
            req=json.loads(result['request']);req.update(retrievalProfile=profile,requestedRetrieval=mode,
                       indexStatus='missing-for-cutoff' if mode=='auto' else 'scan-explicit')
            result.update(retrievalProfile=profile,request=json.dumps(req,ensure_ascii=False))
            return result
        actual='lexical' if mode=='auto' else mode
        pmids=idx.anchored(data,self.vocab,actual)
        profile=f"{'text' if scope=='text' else 'anchored'}-{actual}:{self.catalog['revision']}:{idx.manifest['cutoff']}:{idx.manifest['files']['model.npz']['sha256']}:{idx.manifest['files']['fts.sqlite']['sha256']}"
        request={'source':'knowledge-engine','revision':self.catalog['revision'],'cutoff':cutoff,'indexCutoff':idx.manifest['cutoff'],
                 'kind':data.get('kind'),'terms':data.get('terms'),'arm':data.get('arm'),'requestedRetrieval':mode,
                 'retrievalProfile':profile,'scope':scope,'ranking':('strict title/abstract phrases' if scope=='text' else 'strict MeSH/phrase gates')+('; BM25 + LSA RRF within 100 candidates' if actual=='hybrid' else '; BM25')}
        papers=load_papers(self.db,pmids,self.vocab,cutoff)
        return {'papers':papers,'revision':self.catalog['revision'],'retrievalProfile':profile,'request':json.dumps(request,ensure_ascii=False)}
    def search(self,data):
        cutoff=data.get('cutoff');query=data.get('query');mode=data.get('mode','hybrid');limit=data.get('limit',20)
        idx=self.index(cutoff,required=True)
        pmids=idx.search(query,mode,limit)
        return {'papers':load_papers(self.db,pmids,self.vocab,cutoff),'revision':self.catalog['revision'],
                'indexCutoff':idx.manifest['cutoff'],'mode':mode,'query':query,'encoder':idx.manifest['encoder'],
                'interpretation':'Textual relevance candidates only; not verified evidence or causal relations.'}
    def status(self,cutoff):
        path=index_path(self.root,self.catalog,cutoff)
        if not path.exists():return {'status':'missing','revision':self.catalog['revision'],'cutoff':min(cutoff,self.catalog['end'])}
        idx=self.index(cutoff,required=True)
        return {'status':'ready','manifest':idx.manifest}
