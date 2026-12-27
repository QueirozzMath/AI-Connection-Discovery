#include<bits/stdc++.h>
using namespace std;
using U=uint16_t;
constexpr int N=31111,K=20;
struct Event{U nb,year,size,flag;};
Event hist[N][K];uint64_t ptr[N];int countY[N][60];
int main(){
 for(int y=1965;y<=2021;y++){
 ifstream f("../full/years/"+to_string(y),ios::binary|ios::ate);if(!f)continue;
 vector<U> buf(f.tellg()/2);f.seekg(0);assert(f.read((char*)buf.data(),2*buf.size()));
 for(size_t i=0;i<buf.size();){
 auto x=buf.data()+i+5;U n=x[-1];i+=5+n;assert(i<=buf.size());
 for(int j=0;j<n;j++){
 U a=x[j];++countY[a][y-1965];
 for(int k=0;k<n;k++)if(k!=j)hist[a][ptr[a]++%K]={x[k],U(y),n,U(x[-2]&1)};
 }}
 if(y>=1997&&(y-1997)%4==0){
 ofstream out("history"+to_string(y),ios::binary);
 out.write((char*)countY,sizeof countY);
 for(int a=0;a<N;a++)for(int j=0;j<K;j++)out.write((char*)&hist[a][(ptr[a]+j)%K],sizeof(Event));
 }}
}
