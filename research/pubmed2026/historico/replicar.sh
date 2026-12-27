#!/bin/bash
# Run from the directory containing this script, with an absolute path to full/.
set -euo pipefail
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
full=$(realpath "$1")
work=$(mktemp -d)
echo "$work"
cp *.cpp *.py *.sh vocab.tsv "$work"
cd "$work"
ln -s "$full/data" data
mkdir years
g++ -O3 resolve.cpp -o resolve
g++ -O3 prospect.cpp -o prospect
./resolve 1334 >coverage.txt
./prospect "$full/years" 2>progress.txt
python analise.py >report.txt
bash trimestre.sh
python mesmos.py
