#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export OPENBLAS_NUM_THREADS=1
mkdir -p data cache years
g++ -O3 corrected.cpp -l:libdeflate.so.0 -o extract
g++ -O3 corrected.cpp -l:libdeflate.so.0 -o corrected
g++ -O3 scan.cpp -o scan
g++ -O3 resolve.cpp -o resolve
g++ -O3 -march=native -fopenmp graph.cpp -o graph
python test_graph.py
python ingest.py
python recover.py
python verify.py
(cd .. && python auditoria/comparar_arquivos.py) >verified.txt
if [ -n "$(ls -A years)" ]; then mv years "years.$(date +%s)"; mkdir years; fi
./resolve | tee coverage.txt
python ../ampliacao/parear.py
python panel.py prepare
mkdir -p previous
for f in fold*.bin queries*.csv; do if [ -f "$f" ]; then mv "$f" previous; fi; done
OMP_NUM_THREADS=3 ./graph 512 2021 2>graph.log &
job=$!
for t in 1997 2001 2005 2009 2013 2017 2021; do
 while [ ! -s "fold$t.bin" ]; do kill -0 "$job" || { wait "$job"; test -s "fold$t.bin"; break; }; sleep 2; done
 OMP_NUM_THREADS=1 python metrics.py "$t"
 echo "metrics $t"
done
wait "$job"
python panel.py
python summarize.py
python checks.py | tee checks.txt
python adjusted.py
python diagnostics.py
OMP_NUM_THREADS=1 python strong.py 2001 2005 2009 2013 2017 2021
python comparison.py
