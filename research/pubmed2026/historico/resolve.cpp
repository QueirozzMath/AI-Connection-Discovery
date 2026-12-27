#include<bits/stdc++.h>
using namespace std;
int main(int argc,char**argv){
 int last=argc>1?atoi(argv[1]):1779;
 vector<int> buf;buf.reserve(800000000);
 vector<int> offset(60000000,-1);
 long records=0,replaced=0,deleted=0;
 for(int i=1;i<=last;i++){
 char path[64];sprintf(path,"data/%04d",i);
 ifstream f(path,ios::binary|ios::ate);assert(f);
 size_t sz=f.tellg();assert(sz%4==0&&sz>0);f.seekg(0);
 size_t pos=buf.size();buf.resize(pos+sz/4);
 assert(f.read((char*)&buf[pos],sz));
 while(pos<buf.size()){
 int *r=&buf[pos];assert(r[0]>0&&r[0]<(int)offset.size());
 int &prev=offset[r[0]];records++;
 if(r[4]&8){prev=-1;deleted++;}
 else {if(prev>=0)replaced++;prev=pos;}
 pos+=6+r[5];}
 assert(pos==buf.size());
 }
 int ix[200000]={},date[200000]={},n=0;string line;
 ifstream file("vocab.tsv");while(getline(file,line)){
 istringstream s(line);int u,y;s>>u>>y;assert(u<200000);ix[u]=++n;date[u]=y;}
 assert(n>30000&&n<65535);
 long live=0,books=0,mesh=0,invalid=0,late=0,unmapped=0,kept=0,terms=0,ret=0;
 map<int,FILE*> out;map<int,long> annual;
 for(int pos:offset)if(pos>=0){
 int *r=&buf[pos];live++;if(r[4]&4){books++;continue;}
 if(!r[5])continue;
 mesh++;if(r[4]&2){ret++;continue;}
 int y=max({r[1],r[2],r[3]});
 if(r[1]<1600||y>2026||y<1900||max(r[2],r[3])<1900){invalid++;continue;}
 vector<uint16_t> ids;
 for(int j=0;j<r[5];j++){
 int u=r[6+j];assert(u<200000);
 if(!ix[u]||date[u]==9999){unmapped++;continue;}
 if(date[u]>y){late++;continue;}
 ids.push_back(ix[u]);}
 sort(ids.begin(),ids.end());ids.erase(unique(ids.begin(),ids.end()),ids.end());
 if(!ids.size())continue;
 kept++;terms+=ids.size();annual[y]++;
 if(!out[y])out[y]=fopen(("years/"+to_string(y)).c_str(),"wb");
 uint16_t h[]={(uint16_t)r[0],(uint16_t)(r[0]>>16),(uint16_t)r[1],(uint16_t)r[4],(uint16_t)ids.size()};
 assert(fwrite(h,2,5,out[y])==5);assert(fwrite(ids.data(),2,ids.size(),out[y])==ids.size());
 }
 ofstream a("annual.csv");a<<"year,n\n";for(auto [y,f]:out){assert(!fclose(f));a<<y<<","<<annual[y]<<"\n";}
 cout<<"events replacements deletes live books mesh retracted bad_dates unknown_terms late_terms retained terms\n";
 cout<<records<<" "<<replaced<<" "<<deleted<<" "<<live<<" "<<books<<" "<<mesh<<" "<<ret<<" "<<invalid<<" "<<unmapped<<" "<<late<<" "<<kept<<" "<<terms<<endl;
}
