#include <cassert>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <string>
#include <sstream>
#include <unordered_set>
#include <vector>

int main() {
    // Consulte ../full/resolve.cpp para o layout de cada registro.
    std::vector<int> intro{0};
    std::ifstream vocab("../full/vocab.tsv");
    std::string line;
    while (std::getline(vocab,line)) {
        std::istringstream s(line);
        int ui,year;
        if (!(s>>ui>>year)) return 1;
        intro.push_back(year);
    }
    if (intro.size()<2) return 1;
    std::unordered_set<int> wanted;
    int id;
    while(std::cin >> id) wanted.insert(id);
    for(int y=1985;y<=2026;++y) {
        std::ifstream f("../full/years/"+std::to_string(y),std::ios::binary|std::ios::ate);
        if(!f) continue;
        size_t n=f.tellg();
        assert(n%2==0);
        std::vector<uint16_t> buf(n/2);
        f.seekg(0);
        if(!f.read(reinterpret_cast<char*>(buf.data()), n)) return 2;
        for(size_t i=0;i<buf.size();) {
            assert(i+5<=buf.size());
            const uint16_t* r=buf.data()+i;
            i+=5+r[4];
            assert(i<=buf.size());
            int pmid=r[0]+65536*r[1];
            if(!wanted.count(pmid)) continue;
            int available=0;
            for(int j=0;j<r[4];++j) available+=intro.at(r[5+j])<r[2];
            std::cout<<pmid<<' '<<r[2]<<' '<<r[3]<<' '<<available<<' '<<y<<'\n';
        }
    }
}
