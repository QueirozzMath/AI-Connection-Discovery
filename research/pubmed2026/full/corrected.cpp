#include<bits/stdc++.h>
#include<sys/file.h>
using namespace std;
extern "C" void* libdeflate_alloc_decompressor();
extern "C" int libdeflate_gzip_decompress_ex(void*,const void*,size_t,void*,size_t,size_t*,size_t*);
using V=string_view;
int val(V x,V tag,size_t from=0){
 auto k=x.find(tag,from);if(k==V::npos)return 0;
 k=x.find('>',k);if(k==V::npos)return 0;
 return atoi(x.data()+k+1);
}
int year(V x,V tag){
 auto k=x.find(tag);if(k==V::npos)return 0;
 auto z=x.substr(k,160);auto p=z.find("<Year>");
 auto q=z.find("<MedlineDate>");
 if(q<p){auto sub=z.substr(q+13);sub=sub.substr(0,sub.find("<"));for(size_t i=0;i+4<=sub.size();i++){int v=atoi(sub.data()+i);if(v>=1600&&v<=2100)return v;}return 0;}
 return p==V::npos?0:val(z,"<Year>");
}
void writeRow(int id,int y,int m,int c,int flags,vector<int>& ids){
 assert(id>0);
 int header[]={id,y,m,c,flags,(int)ids.size()};
 fwrite(header,4,6,stdout);fwrite(ids.data(),4,ids.size(),stdout);
}
int main(int argc,char**argv){
 int fd;
 for(int i=0;;i=(i+1)%4){
 fd=open(("cache/slot"+to_string(i)).c_str(),O_CREAT|O_RDWR,0600);
 if(!flock(fd,LOCK_EX|LOCK_NB))break;
 close(fd);if(i==3)usleep(100000);
 }
 ifstream f(argv[1],ios::binary|ios::ate);size_t n=f.tellg();f.seekg(0);
 string s(n,0);f.read(s.data(),n);
 size_t len,used,cap=2200000000UL;char *p=(char*)malloc(cap+1);
 int status=libdeflate_gzip_decompress_ex(libdeflate_alloc_decompressor(),s.data(),n,p,cap,&used,&len);
 assert(!status&&used==n);p[len]=0;
 V all(p,len);assert(all.find("</PubmedArticleSet>")!=V::npos);
 vector<int> ids;
 size_t k=0;
 while((k=all.find("<PubmedArticle>",k))!=V::npos){
 auto end=all.find("</PubmedArticle>",k);assert(end!=V::npos);
 V x=all.substr(k,end-k);k=end;
 int id=val(x,"<PMID");ids.clear();
 int y=year(x,"<PubDate>"),m=year(x,"PubStatus=\"medline\""),c=year(x,"<DateCompleted>");
 auto a=x.find("<MeshHeadingList>");
 if(a!=V::npos){
 auto b=x.find("</MeshHeadingList>",a);assert(b!=V::npos);
 while((a=x.find("<DescriptorName ",a))<b){
 auto q=x.find("UI=\"D",a);if(q>=x.find(">",a)){assert(x.find("UI=\"C",a)<x.find(">",a));a=x.find(">",a);continue;}ids.push_back(atoi(x.data()+q+5));a=q+5;
 }}
 int flags=(x.find(">Review</PublicationType>")!=V::npos)+2*(x.find(">Retracted Publication</PublicationType>")!=V::npos);
 writeRow(id,y,m,c,flags,ids);
 }
 ids.clear();k=0;
 while((k=all.find("<PubmedBookArticle>",k))!=V::npos){writeRow(val(all,"<PMID",k),0,0,0,4,ids);k++;}
 k=0;while((k=all.find("<DeleteCitation",k))!=V::npos){
 auto end=all.find("</DeleteCitation>",k);assert(end!=V::npos);
 while((k=all.find("<PMID",k))<end){writeRow(val(all,"<PMID",k),0,0,0,8,ids);k++;}
 k=end;
 }
 return fflush(stdout)!=0;
}
