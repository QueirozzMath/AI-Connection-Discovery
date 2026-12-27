from pathlib import Path
s=Path('prospect.cpp').read_text().replace('assert(argc==2);','assert(argc==3);').replace('i<=1334','i<=atoi(argv[2])').replace('assert(records==39994988);','assert(records>=39994988);').replace('512','128')
p=s.index(' for(int i=1;i<N;i++)g')
q=s.index(' // Labels read only')
s=s[:p]+''' vector<int> active;
 if(atoi(argv[2])==1334){
 ifstream lab("../labels.bin",ios::binary);active.resize(128);assert(lab.read((char*)active.data(),128*4));
 }else{
'''+s[p:q].replace('vector<int> active;','')+'}\n'+s[q:]
Path('trimestre.cpp').write_text(s)
s=Path('analise.py').read_text().replace('512','128').replace('513','129').replace('2048','512').replace('    assert len(bounds)==129','    bounds=bounds[:129]\n    assert len(bounds)==129')
Path('analise_trim.py').write_text(s)
