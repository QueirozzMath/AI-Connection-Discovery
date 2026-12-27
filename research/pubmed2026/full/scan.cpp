#include<bits/stdc++.h>
using namespace std;
int main(){
 for(int i=1;i<=1779;i++){
 char path[64];sprintf(path,"data/%04d",i);
 ifstream f(path,ios::binary|ios::ate);if(!f)continue;size_t sz=f.tellg();f.seekg(0);
 vector<int> buf(sz/4);assert(f.read((char*)buf.data(),sz));
 for(size_t p=0;p<buf.size();p+=6+buf[p+5])
 if(buf[p+5]&&buf[p+1]<1600)cout<<i<<" "<<buf[p]<<" "<<buf[p+1]<<"\n";
 }}
