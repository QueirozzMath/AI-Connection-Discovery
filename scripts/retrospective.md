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

## Versão 46 · sete cortes e verificação de afirmações

Em diretório vazio, execute os comandos abaixo. O último argumento opcional dos dois programas Node é a pasta local do modelo q8.

```sh
python3 scripts/collect-retrospective.py /tmp/retro46 --expanded
python3 scripts/collect-open.py /tmp/retro46
node scripts/retro.mjs /tmp/retro46 > /tmp/history.json
python3 scripts/landmarks.py /tmp/retro46
node scripts/audit-claims.mjs /tmp/retro46 > /tmp/landmarks.json
```

A prioridade de inclusão de pares foi 2010, 2015, 2020, 1990, 1995, 2000 e 2005. Assim a amostra anterior permanece comparável. As quatro coortes adicionadas são condicionadas à exclusão de pares das três listas mais recentes. Não constituem teste prospectivo independente. As listas vêm da amostra MEDLINE e não do grafo completo de produção. Os pesos não foram reajustados. Na coleta usada para a publicação, um XML foi descartado (PMID 15252458). Disponibilidade de textos e indexação podem mudar.

O indicador primário é coindexação A–C nos cinco anos seguintes. Os PMIDs posteriores não entram no cálculo do ranking. As 48 conexões observadas foram auditadas separadamente, com 60 ocorrências de artigos. Os 25 resumos elegíveis após filtros de tamanho, tempo e retratação foram submetidos à seleção de passagens. Três caminhos tiveram trechos classificados como associação. A afirmação testada nessa etapa é apenas associação entre os extremos. Não há previsão mecanística histórica registrada. Os três trechos incluem uso de instrumento, anatomia e questionário. Não demonstram o encadeamento causal via ponte.

O benchmark de referência usa quatro benefícios e quatro controles de benefício não demonstrado, escolhidos manualmente. A data de corte é o ano anterior à publicação, considerando a data eletrônica se disponível. A presença do par na lista desse ano é verificada separadamente do teste de leitura. Um par já observado não é candidato de descoberta inédita. Zero ocorrências na amostra não implica novidade mundial. Os trechos selecionados são confrontados com as previsões em inglês pelo DeBERTa sem fornecer a etiqueta esperada ao modelo. O limiar de 0,90 é exploratório. Dois controles vêm do VITAL. Abstenção não é acerto e um efeito nulo não equivale a um efeito oposto. A avaliação não estima a precisão do provedor generativo escolhido pelo usuário.

Para hipóteses novas, a revisão em tempo de execução exige correspondência literal da afirmação ao campo de origem e do trecho ao resumo do PMID. A avaliação de correspondência semântica depende do provedor, com segunda leitura opcional pelo NLI. PMIDs não são garantia de amostras independentes. Os resultados requerem conferência humana.

## Versão 47 · seleção, leitura e registro pré-busca

Use o cache da versão 46. Os pesos de SciVerify são baixados do repositório [hitenn577/sciverify-nli-scifact-onnx](https://huggingface.co/hitenn577/sciverify-nli-scifact-onnx/tree/18e9127613efc7f6925e0cbca5df8539ab756e85), revisão 18e9127613efc7f6925e0cbca5df8539ab756e85, sem redistribuição. MiniLM ajustado por SciVerify sobre SciFact do Allen Institute for AI. Uso não comercial sob [CC BY-NC 2.0](https://creativecommons.org/licenses/by-nc/2.0/). Baixe config.json, tokenizer.json, tokenizer_config.json e onnx/model_quantized.onnx, preservando os caminhos em /tmp/sci.

```sh
node scripts/mesh-roles.mjs
node scripts/audit-claims.mjs /tmp/retro46 /tmp/sci > /tmp/claims47
node scripts/retro.mjs /tmp/retro46 /tmp/sci > /tmp/pure47
node scripts/retro.mjs /tmp/retro46 /tmp/sci --roles > /tmp/retro47
node --max-old-space-size=3500 scripts/selection-benchmark.mjs > /tmp/pools47
node scripts/summarize-comparison.mjs /tmp/pure47 /tmp/retro47 /tmp/claims47 /tmp/pools47 > /tmp/comparison.json
```

Os oito ensaios usam exatamente os mesmos trechos e afirmações, limiar 0,90 e leitura local q8. Os 1845 pares já selecionados usam os mesmos cortes e desfechos da versão 46. O desempate por função dá preferência a caminhos com menos termos metodológicos, incluindo os extremos. Esse teste mantém fixa a lista de candidatos. As três associações espúrias ou indiretas já sinalizadas na auditoria anterior também foram sinalizadas pelo SciVerify. Nenhum dos modelos substitui a leitura humana.

A regeneração de candidatos é um teste separado. Em cada ano, construa o grafo cumulativo da amostra. A referência explora duas pontes. A opção biológica prioriza pontes sem rótulo metodológico, explora quatro e aplica o fator (0,7 + 0,3 × raiz do suporte mínimo dividido pelo máximo, com a razão dentro da raiz) × 0,35 elevado ao número de termos metodológicos. Os fatores são heurísticos. O script mesh-roles usa ramos MeSH de diagnóstico, investigação, equipamento e informação, preservando descritores também classificados em domínios biológicos ou terapêuticos. O rótulo pode errar em contextos específicos.

Cada conceito que oferece dez candidatos em ambos os modos contribui dez posições por modo. A unidade é posição por âncora e ano. Um par pode aparecer em mais de uma lista. Esta análise estrutural antecede a leitura de resumos. O desfecho é coindexação em cinco anos. A verificação dos oito ensaios procura o desfecho entre os 80 primeiros a partir da primeira âncora, respeitando o corte do ensaio. Uma posição ausente não comprova falta de relação. As comparações reutilizam a mesma amostra histórica e não são prospectivas.

Antes da verificação interativa, uma transação IndexedDB adiciona uma entrada com UUID, horário do dispositivo, versão do grafo, caminho, hipótese, mecanismo, previsão, termos e referências. A busca aguarda a conclusão da transação. Repetições criam entradas adicionais. O SHA-256 cobre o JSON UTF-8 de {id,created,snapshot} nessa ordem, antes da adição do hash. O arquivo exportado permite conferir versões. Não há carimbo de tempo independente, sincronização entre dispositivos, garantia contra manipulação local ou prevenção de consulta prévia por outros meios.
