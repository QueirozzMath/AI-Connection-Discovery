#include<bits/stdc++.h>
using namespace std;
constexpr int N=31111;
using U=uint16_t;
struct Cell{int n=0;float w=0;};
struct Edge{int id;int n;float w;};
vector<Cell> g[N];
vector<Edge> links[N];
int freq[N],deg[N];
double recent[N],mass[N],s[N],f[N],nxt[N];
bitset<60000000> existed;
template<typename T>vector<T> readfile(string path){
 ifstream file(path,ios::binary|ios::ate);if(!file)return {};
 size_t size=file.tellg();assert(size%sizeof(T)==0);vector<T> data(size/sizeof(T));file.seekg(0);assert(file.read((char*)data.data(),size));return data;}
template<typename Fn>void scan(string folder,Fn fn){
 long n=0;
 for(int t=1900;t<=2026;t++){
 auto buf=readfile<U>(folder+"/"+to_string(t));
 for(size_t j=0;j<buf.size();){
 auto r=&buf[j];j+=5+r[4];assert(j<=buf.size());n++;
 fn(t,r[0]+65536*r[1],r[2],r[3],r+5,r[4]);}}
 cerr<<folder<<" "<<n<<endl;
}
int main(int argc,char**argv){
 assert(argc==3);
 vector<int> active;
 if(atoi(argv[2])==1334){
 ifstream lab("../labels.bin",ios::binary);active.resize(128);assert(lab.read((char*)active.data(),128*4));
 }else{
 for(int i=1;i<N;i++)g[i].resize(i);
 scan("years",[](int t,int id,int pub,int fl,U*x,int n){
 double w=exp2((t-2026)/4.);
 for(int i=0;i<n;i++){
 int a=x[i];freq[a]++;recent[a]+=w;
 for(int j=0;j<i;j++){assert(x[j]<a);auto &e=g[a][x[j]];e.n++;e.w+=w;}
 }});
 
 for(int a=1;a<N;a++)if(freq[a]>=12){
 for(int b:active)if(g[a][b].n){deg[a]++;deg[b]++;}
 active.push_back(a);}
 long count=0;
 for(int a:active)count+=deg[a];
 cerr<<"edges "<<count<<endl;
 for(int a=N-1;a>0;a--){
 if(deg[a]){
 if(links[a].empty())links[a].reserve(deg[a]);
 for(int b:active){if(b>=a)break;
 auto e=g[a][b];if(!e.n)continue;
 if(links[b].empty())links[b].reserve(deg[b]);
 links[b].push_back({a,e.n,e.w});links[a].push_back({b,e.n,e.w});}}
 vector<Cell>().swap(g[a]);}
 for(int a:active){
 sort(links[a].begin(),links[a].end(),[](Edge a,Edge b){return a.id<b.id;});
 for(auto e:links[a]){mass[a]+=e.n;s[a]+=e.w;}
 if(mass[a])f[a]=sqrt(s[a]/mass[a]);}
 for(int i=0;i<250;i++){
 double err=0;
 for(int a:active)if(mass[a]){
 double u=0;for(auto e:links[a])u+=e.n*f[e.id];
 double ratio=f[a]*u/s[a];err=max(err,abs(ratio-1));nxt[a]=f[a]/sqrt(ratio);}
 if(err<1e-5){cerr<<"balanced "<<i<<" "<<err<<endl;break;}
 assert(i<249);copy(nxt,nxt+N,f);}
 shuffle(active.begin(),active.end(),mt19937(743+2026));active.resize(128);
 ofstream out("pred.bin",ios::binary);
 for(int a:active){
 vector<float> aa(N),ra(N),w(N),q(N),w0(N);vector<bool> ok(N),seen(N);seen[a]=true;
 for(auto edge:links[a]){
 int b=edge.id;seen[b]=true;
 float inv=1./deg[b],ad=1./log(max(2,deg[b]));
 float m=edge.n*f[a]*f[b]*f[b]/max(1.,s[b]),mul=edge.w/max(1.,s[b]),base=edge.n/mass[b];
 for(auto e:links[b]){
 int c=e.id;aa[c]+=ad;ra[c]+=inv;w[c]+=mul*e.w;q[c]+=m*e.n*f[c];w0[c]+=base*e.n;
 if(edge.n>=2&&e.n>=2)ok[c]=true;}}
 for(int c=1;c<N;c++)if(ok[c]&&!seen[c]){
 float h=ra[c]*sqrt(recent[c]/freq[c]*recent[a]/freq[a]);
 assert(q[c]>0);
 float row[]={float(a),float(c),aa[c],ra[c],h,w[c],q[c],w0[c],float(h*sqrt(w[c]/q[c]))};
 out.write((char*)row,sizeof(row));}}
 out.close();assert(out);
}
 // Labels read only after predictions have been frozen.
 long records=0;
 for(int i=1;i<=atoi(argv[2]);i++){
 char path[64];sprintf(path,"data/%04d",i);auto buf=readfile<int>(path);assert(!buf.empty());
 for(size_t j=0;j<buf.size();){int* r=&buf[j];assert(r[0]>0&&r[0]<60000000);existed.set(r[0]);j+=6+r[5];records++;}}
 assert(records>=39994988);
 vector<int> pos(N,-1);for(int i=0;i<128;i++)pos[active[i]]=i;
 vector<unsigned char> labels(128*N);
 scan(argv[1],[&](int t,int id,int pub,int fl,U*x,int n){
 int label=1|((!existed.test(id)&&pub==2026&&!(fl&1))?2:0);
 for(int i=0;i<n;i++)if(pos[x[i]]>=0)for(int j=0;j<n;j++)labels[pos[x[i]]*N+x[j]]|=label;});
 ofstream lab("labels.bin",ios::binary);
 for(int i=0;i<128;i++)lab.write((char*)&active[i],4);
 lab.write((char*)labels.data(),labels.size());lab.close();assert(lab);}
