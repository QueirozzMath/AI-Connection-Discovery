# Comparadores temporais no corte de 2021

## Desenho e resultados

A avaliação inclui os 13.355.990 candidatos direcionados das 512 consultas de full/fold2021.bin. Não amostramos negativos no teste. Cada descritor tem pelo menos 12 documentos anteriores ou contemporâneos ao corte. O par nunca coocorreu no histórico observado e existe pelo menos uma ponte com dois documentos em cada lado. Um par pode aparecer em ambos os sentidos.

| Modelo | MAP primeira | P@20 primeira | MAP recorrente | P@20 recorrente |
|---|---:|---:|---:|---:|
| EdgeBank | 0,005085 | 0,004297 | 0,000590 | 0,000391 |
| GraphMixer | 0,035486 | 0,090690 | 0,032383 | 0,020801 |
| TGAT | 0,034177 | 0,083952 | 0,029366 | 0,019954 |
| RA | 0,037208 | 0,082227 | 0,016783 | 0,012891 |
| H | 0,056768 | 0,125195 | 0,048300 | 0,025684 |
| W4 | 0,051101 | 0,104883 | 0,033188 | 0,022168 |

O desfecho 2 é a primeira coocorrência em 2022–2025, com 55.983 positivos. O desfecho 3 exige coocorrência em dois anos ou mais desse período em publicações sem a marca Review, com 4.618 positivos. MAP calcula a média da AP nas consultas com algum positivo, respectivamente 482 e 359. P@20 inclui todas as 512. A AP agrupa empates e os cortes de orçamento usam permutação determinística comum aos modelos. Em verificar.py, 3.072 linhas das três heurísticas coincidem com as métricas de referência em full/queries2021.csv. H obteve os melhores valores nas quatro colunas desta seleção. GraphMixer superou RA em P@20 e no desfecho recorrente. Este único corte exploratório não sustenta uma conclusão geral de superioridade.

## Modelos e adaptações

- [EdgeBank, Poursafaei et al., NeurIPS 2022](https://openreview.net/forum?id=1GVpwr2Tfdg). Na versão de memória ilimitada, o escore é o indicador de presença histórica do par. Todos os candidatos são inéditos por construção. O código usa diretamente o vetor nulo equivalente, cuja AP é a prevalência por consulta. Esse controle mede o efeito de excluir recorrências históricas.
- [GraphMixer, Cong et al., ICLR 2023](https://openreview.net/forum?id=ayPPc0SyLv1). Reimplementação em PyTorch da arquitetura de [DyGLib](https://github.com/yule-BUAA/DyGLib/blob/3aacc36b94b8d2d8293d70a74fdf6d39089b4163/models/GraphMixer.py), com codificação cossenoidal fixa de 16 frequências, dois blocos de mistura de tokens e canais, 20 tokens, 18 canais, expansão 0,5 e 4, dropout 0,1 e classificador MergeLayer de largura 26. A agregação de atributos segue a média após pesos softmax do código de referência. O histórico de cada nó é comum a todas as consultas do corte e permite pré-computar as representações no teste. A implementação é independente e não foi validada bit a bit contra DyGLib.
- Cada artigo gera um evento por par ordenado de descritores. São retidos os 20 eventos mais recentes de cada descritor desde 1965, inclusive vizinhos raros, com preenchimento à esquerda. O ano é o de disponibilidade usado pelo pipeline full. Dentro do ano vale a ordem do arquivo e do identificador interno, uma aproximação sem cronologia fina. A idade usa o início do ano seguinte ao corte. Os atributos de cada evento incluem a raiz MeSH do vizinho indicada em vocab.tsv, log(1 + tamanho do artigo em descritores) e indicador de revisão. Os 26 atributos por nó incluem 16 indicadores de raiz, log(1 + volume), recência média com meia-vida de quatro anos e log(1 + contagem) para cada um dos oito anos mais recentes. O vocabulário atual pode divergir da taxonomia histórica.
- Treino sobre o corte de 2017 para prever primeira ocorrência em 2018–2021. De 151.866 positivos e 12.402.642 negativos, sorteiam-se com reposição 128 de cada por lote, 500 atualizações Adam com taxa 0,002, entropia cruzada binária e semente 42. A mesma saída ordena os dois desfechos. O treinamento balanceado não calibra probabilidades. A avaliação anual com horizonte de quatro anos difere da previsão online de eventos. A ausência de busca de hiperparâmetros, o curto histórico de eventos e a ausência de atributos explícitos de vizinhos comuns no GraphMixer limitam a comparação. Não há teste de significância entre modelos nesta pasta.

## Reprodução

Em temporal/, com os dados de full/ gerados e Python 3.12, NumPy 2.3.5, pandas 2.2.3 e PyTorch CPU 2.5.1, execute

```bash
g++ -O3 -std=c++17 histories.cpp -o histories
./histories
python benchmark.py
OPENBLAS_NUM_THREADS=1 python verificar.py
```

Os dois primeiros comandos podem ser omitidos se history2017 e history2021 estiverem presentes. O treino requer fold2017.bin e fold2021.bin, além de vocab.tsv. verificar.py usa queries2021.csv da pasta full. As saídas são weights.pt, queries.csv e summary.csv. A execução original foi registrada em run.log.

## Extensão com três sementes

O quadro inicial registra as médias das três sementes para cada rede. Para comparar modelos, usar as médias de aggregate.csv. O arquivo byseed.csv traz os valores individuais, com 0 reservado aos controles fixos. Nos dois modelos, os geradores NumPy e PyTorch recebem a mesma semente por rodada, com um thread e as mesmas sequências de pares no treino. As sementes 42, 43 e 44 afetam a inicialização, o dropout e os exemplos amostrados. A configuração de reprodução ativa algoritmos determinísticos do PyTorch. A primeira execução de GraphMixer 42 usou as mesmas sementes e CPU de um thread, antes de ativar a verificação estrita de determinismo.

[TGAT, Xu et al., ICLR 2020](https://openreview.net/forum?id=rJeW1yHYwH) usa a estrutura da implementação [DyGLib](https://github.com/yule-BUAA/DyGLib/blob/3aacc36b94b8d2d8293d70a74fdf6d39089b4163/models/TGAT.py) com uma camada e duas cabeças de atenção de 21 dimensões. O tempo é representado por 16 cossenos com fase e frequência treináveis. A consulta concatena o vetor do descritor e a codificação do intervalo zero. Chaves e valores usam os atributos do vizinho, do evento e do intervalo decorrido. Após atenção com máscara de preenchimento, a rede aplica uma conexão residual, normalização e fusão com os atributos originais do nó. O classificador, os atributos, o histórico, o dropout, o otimizador e o orçamento de treino seguem o protocolo de GraphMixer. A profundidade de uma camada limita a representação multissalto e o uso de históricos de tamanho 20 pode excluir pontes antigas. As duas redes são adaptações em corte anual das arquiteturas publicadas.

Para refazer as seis execuções, após a preparação dos históricos, execute

```bash
python repeated.py
python aggregate.py
OPENBLAS_NUM_THREADS=1 python verificar.py
```

A opção --resume em repeated.py pula execuções com sumário já gravado. O código de agregação verifica a igualdade das quatro referências em todas as sementes. Os desvios-padrão são amostrais entre treinos e não estimam incerteza sobre anos futuros. Em paired.csv, o contraste é MAP de H menos a média da MAP do concorrente. A reamostragem usa 5.000 sorteios de consultas com reposição após tirar a média das sementes por consulta. Intervalos percentis de 95% são diagnósticos condicionais ao corte e às sementes. Artigos e descritores compartilhados podem gerar dependências entre consultas.

A repetição de GraphMixer 42 com determinismo estrito produziu tensores de parâmetros idênticos aos do treino original. O teste está em deterministic_check.py e seu registro em determinism.log.

## Reavaliação em seis cortes

Recompile histories.cpp e execute histories conforme acima. Execute python rolling.py tg e python rolling.py gm nesta pasta e depois python combine.py. Os CSV por consulta permitem repetir a última etapa sem treinamento. A semente 42 é fixa. Cada treino usa o corte quatro anos antes do teste. A média simples das MAP de primeira ligação entre 2001 e 2021 foi 0,07280 para GraphMixer, 0,07403 para TGAT, 0,12057 para H e 0,12322 para S½. O corte de 2021 repete a primeira semente. Os intervalos em rolling.csv reamostram consultas em cada corte, com treinamento fixo.
