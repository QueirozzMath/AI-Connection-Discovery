#include<bits/stdc++.h>
using namespace std;
using U=uint16_t;
constexpr int N=31111;
using Byte=unsigned char;
unsigned (*adj)[N];float (*wt)[N];
int freq[N],deg[N],intro[N];double recent[N],strength[N];
struct Doc{int id,y,flag;vector<U> terms;};
vector<Doc> panel;
set<int> targets;
template<class Fun> void each(int y,Fun fun){
 ifstream f("years/"+to_string(y),ios::binary|ios::ate);if(!f)return;
 size_t n=f.tellg();f.seekg(0); vector<U> buf(n/2);
 assert(f.read((char*)buf.data(),n));
 for(size_t i=0;i<buf.size();){
 U *p=&buf[i];i+=5+p[4];assert(i<=buf.size());
 fun(p[0]+65536*p[1],p[2],p[3],p+5,p[4]);}
}
void update(int y){
 double w=exp2((y-2022)/4.);
 each(y,[&](int id,int pub,int flags,U* x,int n){
 for(int i=0;i<n;i++){
 int a=x[i];freq[a]++;recent[a]+=w;
 for(int j=0;j<n;j++)if(i!=j){
 int b=x[j];adj[a][b]++;
 wt[a][b]+=w;
 }}});
}
vector<vector<U>> nb(N);
double mass[N],factor[N],nextf[N];
struct Edge {int id;float n,w;};
vector<vector<Edge>> linksByNode(N);
void balance(int year){
 for(int i=1;i<N;i++)if(freq[i]>=12){
  mass[i]=0;linksByNode[i].clear();
  for(int j:nb[i]){
   mass[i]+=adj[i][j];linksByNode[i].push_back({j,float(adj[i][j]),wt[i][j]});
  }
  if(mass[i])factor[i]=sqrt(strength[i]/mass[i]);
 }
 for(int it=0;it<250;it++){
  double err=0;
  #pragma omp parallel for reduction(max:err) schedule(dynamic,64)
  for(int i=1;i<N;i++)if(mass[i]){
   double q=0;
   for(auto e:linksByNode[i])q+=e.n*factor[e.id];
   double ratio=factor[i]*q/strength[i];
   err=max(err,abs(1.-ratio));
   nextf[i]=factor[i]/sqrt(ratio);
  }
  if(err<1e-5){cerr<<"balance "<<year<<" "<<it<<" "<<err<<endl;return;}
  copy(nextf,nextf+N,factor);
 }
 throw runtime_error("did not converge");
}
void prepare(bool fold){
 vector<int> active;
 for(int a=1;a<N;a++)if(freq[a]>=12)active.push_back(a);
 #pragma omp parallel for schedule(dynamic,16)
 for(int a:active){
 int d=0;double s=0;
 if(fold)nb[a].clear();
 for(int b:active)if(adj[a][b]){
 d++;if(fold){nb[a].push_back(b);s+=wt[a][b];}}
 deg[a]=d;strength[a]=s;
 }
}
ofstream cas("case_pairs.csv");
void evaluateCases(int t){
 for(auto &p:panel)if(p.y==t+1){
 auto &x=p.terms;
 for(int a:x)for(int c:x)if(c>a&&intro[a]<=t&&intro[c]<=t){
 int cn=0,sup=0;double ra=0,h=0;
 bool mature=freq[a]>=12&&freq[c]>=12;
 if(mature&&!adj[a][c]){
 for(int b=1;b<N;b++)if(freq[b]>=12&&adj[a][b]&&adj[c][b]){
 cn++;sup+=(adj[a][b]>=2&&adj[c][b]>=2);ra+=1./deg[b];}
 h=ra*sqrt(recent[a]*recent[c]/freq[a]/freq[c])*exp2((2022-t)/4.);
 }
 cas<<p.id<<','<<p.y<<','<<a<<','<<c<<','<<freq[a]<<','<<freq[c]<<','<<min(2u,adj[a][c])<<','<<cn<<','<<sup<<','<<ra<<','<<h<<'\n';
 }}cas.flush();
}
struct Row{float a,c,y,repeat,cn,aa,ra,h,w,pa,rec,vol,cos,bridge,nullModel,w0;};
void fold(int t,int k){
 balance(t);vector<int> anchors;
 for(int i=1;i<N;i++)if(freq[i]>=12)anchors.push_back(i);
 shuffle(anchors.begin(),anchors.end(),mt19937(743+t));anchors.resize(min(k,(int)anchors.size()));
 vector<int> pos(N,-1);
 for(int i=0;i<(int)anchors.size();i++)pos[anchors[i]]=i;
 vector<Byte> future(anchors.size()*N);
 for(int y=t+1;y<=t+4;y++)each(y,[&](int id,int pub,int fl,U* x,int n){
 for(int i=0;i<n;i++)if(pos[x[i]]>=0){
 Byte *row=future.data()+pos[x[i]]*N;
 for(int j=0;j<n;j++)row[x[j]]|=1|((fl&1)?0:1<<(y-t));}});
 string name="fold"+to_string(t);
 FILE *out=fopen((name+".tmp").c_str(),"wb");assert(out);
 double scale=exp2((2022-t)/4.);
 #pragma omp parallel for schedule(dynamic)
 for(int a:anchors){
 vector<float> cn(N),aa(N),ra(N),w(N),br(N),q(N),w0(N);
 vector<Byte> ok(N);
 for(int b:nb[a]){
 float inv=1./deg[b],ad=1./log(max(2,deg[b]));
 float mul=scale*scale*wt[a][b]/max(1.,scale*strength[b]);
 auto links=adj[b];auto weights=wt[b];bool strong=adj[a][b]>=2;
 float base=adj[a][b]/mass[b];
 float m=scale*scale*adj[a][b]*factor[a]*factor[b]*factor[b]/max(1.,scale*strength[b]);
 for(auto e:linksByNode[b]){
 int c=e.id;w0[c]+=base*e.n;q[c]+=m*e.n*factor[c];
 cn[c]++;ra[c]+=inv;aa[c]+=ad;w[c]+=mul*e.w;
 if(strong&&e.n>=2){ok[c]=1;br[c]+=inv;}
 }}
 vector<Row> rows;
 for(int c=1;c<N;c++)if(c!=a&&ok[c]&&!adj[a][c]){
 int y=future[pos[a]*N+c];
 float r=scale*recent[c]/freq[c];
 float h=ra[c]*sqrt(r*scale*recent[a]/freq[a]);
 rows.push_back({float(a),float(c),float(y&1),float(__builtin_popcount(y>>1)>=2),cn[c],aa[c],ra[c],h,w[c],float(freq[c]),r,float(scale*recent[c]),float(cn[c]/sqrt(double(deg[a])*deg[c])),br[c],q[c],w0[c]});
 }
 #pragma omp critical
 {assert(fwrite(rows.data(),sizeof(Row),rows.size(),out)==rows.size());}
 }
 assert(!fclose(out));rename((name+".tmp").c_str(),(name+".bin").c_str());
 cerr<<"fold "<<t<<" complete\n";
}
int main(int argc,char**argv){
 int k=argc>1?atoi(argv[1]):512;
 int stop=argc>2?atoi(argv[2]):2021;
 adj=(unsigned(*)[N])calloc(size_t(N)*N,4);wt=(float(*)[N])calloc(size_t(N)*N,4);
 assert(adj&&wt);
 ifstream v("vocab.tsv");string l;int u,d=0;
 while(getline(v,l)){istringstream s(l);s>>u>>intro[++d];}assert(d==N-1);
 ifstream f("targets.txt");while(f>>u)targets.insert(u);
 set<int> dates;
 for(int y=1900;y<=2026;y++)each(y,[&](int id,int pub,int fl,U*x,int n){
 if(targets.count(id)){panel.push_back({id,pub,fl,vector<U>(x,x+n)});dates.insert(pub-1);}});
 cas<<"pmid,year,a,c,fa,fc,prior,cn,support,ra,h\n";
 for(int t=1900;t<=max(stop,dates.empty()?0:*dates.rbegin());t++){
 update(t);bool test=t>=1997&&t<=stop&&(t-1997)%4==0&&k;
 if(test||dates.count(t))prepare(test);
 if(dates.count(t))evaluateCases(t);
 if(test)fold(t,k);
 }
}
