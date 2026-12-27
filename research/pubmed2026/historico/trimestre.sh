#!/bin/bash
set -euo pipefail
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python prepara.py
g++ -O3 trimestre.cpp -o trimestre
for t in 1430 1557 1702; do
 mkdir -p "$t/years"
 (cd "$t"; ln -s ../data data; ln -s ../vocab.tsv vocab.tsv; ../resolve "$t" > coverage.txt)
done
for pair in 1334-1430 1430-1557 1557-1702; do
 a=${pair%-*}; b=${pair#*-}
 mkdir -p "$a"
 (cd "$a"; if [ "$a" = 1334 ]; then ln -s ../data data; ln -s ../pred.bin pred.bin; fi
 ../trimestre "../$b/years" "$a" 2>progress.txt
 python ../analise_trim.py > report.txt)
done
