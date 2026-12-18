"""Live HTTP smoke test for a sealed search index (no article texts logged)."""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request


def smoke(root, audit, port):
    token=secrets.token_urlsafe(32);url=f'http://127.0.0.1:{port}'
    env=dict(os.environ,MAP_API_TOKEN=token)
    proc=subprocess.Popen([sys.executable,'-m','pipeline.knowledge_engine.api','--root',str(root),'--port',str(port)],env=env,stdout=subprocess.DEVNULL)
    def request(path,data=None,auth=True):
        headers={'Content-Type':'application/json'}
        if auth:headers['Authorization']='Bearer '+token
        r=urllib.request.Request(url+path,None if data is None else json.dumps(data).encode(),headers)
        try:
            with urllib.request.urlopen(r,timeout=45) as b:return b.status,json.load(b)
        except urllib.error.HTTPError as e:return e.code,json.load(e)
    try:
        for _ in range(100):
            if proc.poll() is not None:raise RuntimeError('API exited')
            try:status,cat=request('/metadata');break
            except urllib.error.URLError:time.sleep(.2)
        else:raise RuntimeError('API startup timed out')
        assert status==200 and cat['revision']==audit['catalog']['revision']
        cutoff=audit['manifest']['cutoff']
        status,index=request('/search-index');assert status==200
        if cutoff==cat['end']:assert index['status']=='ready' and index['manifest']['documents']==audit['manifest']['documents']
        statuses={'metadata':200,'searchIndex':status}
        statuses['unauthorized']=request('/search-index',auth=False)[0];assert statuses['unauthorized']==401
        for mode in ('lexical','semantic','hybrid'):
            status,result=request('/search',{'query':'mitochondrial oxidative stress','mode':mode,'cutoff':cutoff,'limit':5})
            assert status==200 and result['revision']==cat['revision'] and result['indexCutoff']==cutoff and result['mode']==mode
            assert len(result['papers'])<=5 and all(p['year']<=cutoff for p in result['papers'])
            statuses[mode]=status
        q={'terms':['Oxidative stress','Mitochondria'],'kind':'pair','cutoff':cutoff,'limit':5,'retrieval':'hybrid'}
        status,e=request('/evidence',q);assert status==200 and e['retrievalProfile'].startswith('anchored-hybrid:')
        assert all(p['year']<=cutoff for p in e['papers']);statuses['anchoredEvidence']=status
        status,auto=request('/evidence',{**q,'retrieval':'auto'});assert status==200 and auto['retrievalProfile'].startswith('anchored-lexical:')
        statuses['autoLexical']=status
        statuses['invalid']=request('/search',{'query':'','mode':'hybrid','cutoff':cutoff,'limit':5})[0];assert statuses['invalid']==400
        # In the operational run there is only the current-year index. Verify explicit failure on missing cutoff.
        older=cutoff-1
        older_path=root/'search'/cat['revision']/str(older)
        if older>=1800 and not older_path.exists():
            statuses['missingCutoff']=request('/search',{'query':'oxidative stress','mode':'hybrid','cutoff':older,'limit':5})[0]
            assert statuses['missingCutoff']==503
        return statuses
    finally:proc.terminate();proc.wait(timeout=10)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root',type=Path,required=True);p.add_argument('--audit',type=Path,required=True);p.add_argument('--port',type=int,default=8092)
    a=p.parse_args();audit=json.loads(a.audit.read_text());result=smoke(a.root,audit,a.port)
    audit['httpSmoke']=result;a.audit.write_text(json.dumps(audit,indent=2,ensure_ascii=False)+'\n');print(json.dumps(result))

if __name__=='__main__':main()
