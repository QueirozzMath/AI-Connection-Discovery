set -eu
root=$(realpath "$1")
work=$(mktemp -d)
echo "$work"
cd "$work"
ln -s "$root/years" years
cp "$root/vocab.tsv" .
sha256sum -c "$root/years.sha256" > check
sed 's/t>=1997\&\&t<=stop\&\&(t-1997)%4==0/t==2026/;s/y<=t+4/y<=t/' "$root/graph.cpp" >freeze.cpp
g++ -O3 -march=native -fopenmp freeze.cpp -o freeze
OMP_NUM_THREADS=2 ./freeze 512 2026
