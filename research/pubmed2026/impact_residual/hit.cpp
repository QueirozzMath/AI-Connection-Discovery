#include<bits/stdc++.h>
using namespace std;
int main(int argc,char**argv){
 int t=atoi(argv[1]);map<int,map<int,array<int,3>>> hit;
 int a,c;while(cin>>a>>c)hit[a][c]={};
 bool active[65536]={};for(auto &x:hit)active[x.first]=true;
 for(int y=t+1;y<=t+4;++y){
 ifstream f("../full/years/"+to_string(y),ios::binary|ios::ate);assert(f);size_t n=f.tellg();f.seekg(0);
 vector<uint16_t> v(n/2);assert(f.read((char*)v.data(),n));
 for(size_t i=0;i<v.size();){
 auto p=v.data()+i;i+=5+p[4];if(p[2]<=t||p[3])continue;
 int id=p[0]+65536*p[1];
 for(int k=0;k<p[4];++k)if(active[p[k+5]]){
 auto &m=hit[p[k+5]];
 for(int j=0;j<p[4];++j){auto it=m.find(p[j+5]);if(it!=m.end()&&!it->second[0])it->second={id,p[2],p[4]};}
 }}}
 for(auto &[a,m]:hit)for(auto &[c,v]:m)if(v[0])cout<<a<<" "<<c<<" "<<v[0]<<" "<<v[1]<<" "<<v[2]<<"\n";
}
