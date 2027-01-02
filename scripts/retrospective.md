# Backtest de conexões

Execute na raiz com Node 24, Python 3 e curl. Use uma pasta vazia fora do repositório para não publicar resumos.

```sh
python3 scripts/collect-retrospective.py /tmp/retro
node scripts/retro.mjs /tmp/retro > /tmp/report.json
```

O segundo comando aceita um diretório local do modelo como último argumento. A execução registrada usou Xenova/nli-deberta-v3-xsmall quantizado em q8. O PubMed, a indexação MeSH e os arquivos do modelo podem mudar. O relatório agregado está em src/lib/retro-results.json.

Amostra MEDLINE do projeto, 1985–2025. Para cada lista histórica de 300 candidatos (2010, 2015 e 2020), usamos a primeira ponte, duas ou mais publicações por ligação, sem A–C até o ano inclusive e sem pares repetidos entre cortes. Até oito PMIDs recentes por ligação. Recuperamos 3830 registros, 1166 com resumo de pelo menos 80 caracteres. O ano vem do corpus. Desfecho binário observado na amostra nos cinco anos seguintes. Ausência de coindexação não implica refutação.

Comparamos a ordem original com a reordenação por prioridades e força das evidências, variando um fator por vez. Empates mantêm a ordem original. AP é a média das precisões nas posições com desfecho positivo. A validação compara os pesos dentro da pré-seleção histórica. Não testa todo o universo de pares, a qualidade causal nem o texto gerado. A cobertura é pequena e os modelos e o vocabulário são posteriores aos cortes. Não houve ajuste dos pesos após avaliar 2020. Empates nas métricas não demonstram equivalência.

## Reavaliação com recuperação ampliada

A seção anterior descreve a versão 44, preservada em retro-baseline.json. Para a versão atual execute, em pasta nova, os comandos abaixo.

```sh
python3 scripts/collect-retrospective.py /tmp/retro45
python3 scripts/collect-open.py /tmp/retro45
node scripts/retro.mjs /tmp/retro45 > /tmp/report45.json
```

Mesmos pares e janelas, até 24 PMIDs por ligação no corpus. Consulta complementar por PMID ao Europe PMC e XML aberto verificado por PMID, PMCID e data. Na repetição exigimos ano do texto compatível com o do registro. As datas de disponibilização dos XML não foram reconstruídas. O arquivo de resultados contém contagens globais repetidas por corte. A busca interativa usa PubMed ao vivo e limita o XML aos três primeiros textos abertos por ligação, priorizando registros sem resumo. O ranking pode aproveitar trechos sem resumo, enquanto a liberação da geração mantém seu limiar de resumos.

As ampliações foram avaliadas em conjunto. A comparação reutiliza 2020 e portanto é exploratória. AP é sensível aos poucos eventos. Houve 129 caminhos com pelo menos uma inferência, antes 43. Entre os primeiros 50, o NLI passou de três para dois acertos somando os três cortes. Os limites de coleta e o uso de sinônimos contemporâneos impedem uma simulação integral da disponibilidade histórica.
