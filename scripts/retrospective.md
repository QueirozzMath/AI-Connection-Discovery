# Backtest de conexões

Execute na raiz com Node 24, Python 3 e curl. Use uma pasta vazia fora do repositório para não publicar resumos.

```sh
python3 scripts/collect-retrospective.py /tmp/retro
node scripts/retro.mjs /tmp/retro > /tmp/report.json
```

O segundo comando aceita um diretório local do modelo como último argumento. A execução registrada usou Xenova/nli-deberta-v3-xsmall quantizado em q8. O PubMed, a indexação MeSH e os arquivos do modelo podem mudar. O relatório agregado está em src/lib/retro-results.json.

Amostra MEDLINE do projeto, 1985–2025. Para cada lista histórica de 300 candidatos (2010, 2015 e 2020), usamos a primeira ponte, duas ou mais publicações por ligação, sem A–C até o ano inclusive e sem pares repetidos entre cortes. Até oito PMIDs recentes por ligação. Recuperamos 3830 registros, 1166 com resumo de pelo menos 80 caracteres. O ano vem do corpus. Desfecho binário observado na amostra nos cinco anos seguintes. Ausência de coindexação não implica refutação.

Comparamos a ordem original com a reordenação por prioridades e força das evidências, variando um fator por vez. Empates mantêm a ordem original. AP é a média das precisões nas posições com desfecho positivo. A validação compara os pesos dentro da pré-seleção histórica. Não testa todo o universo de pares, a qualidade causal nem o texto gerado. A cobertura é pequena e os modelos e o vocabulário são posteriores aos cortes. Não houve ajuste dos pesos após avaliar 2020. Empates nas métricas não demonstram equivalência.
