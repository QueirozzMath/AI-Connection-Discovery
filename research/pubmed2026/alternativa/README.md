# O peso de pontes com evidência nos dois braços

Para cada par elegível, seja p a fração da massa do Resource Allocation (RA) que passa por pontes com dois ou mais PMIDs em **cada** braço. O numerador soma 1/grau(b) apenas sobre essas pontes. O denominador soma os mesmos pesos sobre todas as pontes. A elegibilidade do benchmark já exige ao menos uma ponte com suporte. A nova variável diferencia candidatos dentro desse conjunto, sem excluir qualquer par adicional. Os PMIDs podem vir de trabalhos da mesma equipe ou de registros com vários descritores comuns.

Sejam R = W4/Q e S = H √R, com os pesos do estudo principal. A hipótese inicial é que o ajuste por R deva ser menor quando poucos caminhos têm suporte. Testei as seguintes variantes em todos os cortes, com coeficientes fixos. A comparação entre variantes é exploratória.

| Nome no CSV | Escore | O que muda |
|---|---|---|
| smooth | H √((R + 1 − p)/(2 − p)) | Puxa a razão para 1 se p for pequeno |
| support | smooth × √(1 + p) | Também premia o suporte |
| count | S × √(1 + p) | Premia o suporte sem suavizar R |
| main | support × r(C)^(1/4) | Acrescenta atividade relativa do destino |
| activity | S × r(C)^(1/4) | Isola a atividade relativa |
| exposure | S × v(C)^(1/8) | Usa o volume recente absoluto |

r(C) é a média dos pesos temporais dos artigos do destino e v(C) é a soma. O multiplicador √(1+p) varia de 1 a √2. A transformação preserva o sinal dos caminhos de suporte unitário. Não estima probabilidade de replicação.

## Avaliação

Os 74.377.288 pares ordenados provêm dos sete arquivos fold do estudo. O cálculo usa todas as 512 consultas por corte, com horizonte de quatro anos. Para AP, exclui apenas consultas sem positivos. A precisão entre os 20 primeiros e os acertos nos primeiros 100 incluem todas as consultas. A MAP é calculada dentro de cada corte e depois se toma a média dos sete valores. O código confere AP e P20 de H e S contra os resultados da extensão. O desfecho repeat exige dois anos distintos com artigos sem o tipo exato Review.

Use `python avaliar.py /caminho/para/full` com os arquivos binários do estudo e `python resumo.py` para conferir as tabelas. O segundo comando funciona diretamente com os CSV por consulta. Os intervalos de pareado.csv usam 4.000 reamostragens pareadas de consultas em cada corte. Em robustez.csv, positive e above_zero contam diferenças positivas e intervalos totalmente positivos. As colunas loo_min e loo_max mostram os extremos das médias quando se remove um corte por vez. Há dependência entre consultas e nenhum ajuste por multiplicidade. Uma validação com outra edição, escolhida antes da avaliação, é necessária para uma conclusão confirmatória.

## Resultados

A hipótese inicial recebeu pouco apoio. Suavizar R isoladamente reduziu a MAP de primeira coindexação em 0,000372 na média. A melhor variante explorada para esse desfecho foi a ablação **count**, que usa a fração de suporte como multiplicador direto. Em notação compacta, o escore é **H √[(W4/Q)(1 + RA_suportado/RA)]**. A AP de primeira coindexação aumentou em 2.496 das 3.537 consultas válidas em relação a S. A diferença média foi positiva em todos os cortes, com os sete intervalos acima de zero frente a H e S. Ao retirar um corte por vez, o ganho médio sobre S variou de 0,001120 a 0,001242.

| Corte | MAP H | MAP S | MAP count | Δ ante S, IC 95% |
|---|---:|---:|---:|---:|
| 1997 | 0,171124 | 0,171819 | 0,173384 | 0,001565 [0,001346, 0,001811] |
| 2001 | 0,158424 | 0,160270 | 0,161529 | 0,001259 [0,001032, 0,001547] |
| 2005 | 0,149815 | 0,153268 | 0,154541 | 0,001273 [0,001026, 0,001529] |
| 2009 | 0,136411 | 0,139130 | 0,140174 | 0,001044 [0,000805, 0,001328] |
| 2013 | 0,116922 | 0,119795 | 0,120639 | 0,000844 [0,000576, 0,001162] |
| 2017 | 0,105083 | 0,108433 | 0,109263 | 0,000830 [0,000598, 0,001085] |
| 2021 | 0,056768 | 0,058398 | 0,059866 | 0,001468 [0,000298, 0,003688] |
| Média | 0,127792 | 0,130159 | 0,131342 | 0,001183 |

O tamanho do efeito no topo é modesto. A precisão de primeira coindexação nos primeiros 20 passou de 32,348% com S a 32,570% com count. O número médio de acertos no topo 100 cresceu de 23,340 para 23,455. Para recorrência, a MAP aumentou de 0,073808 para 0,074625. Os intervalos frente a S foram positivos em quatro cortes para P20 de primeira ligação e em quatro para MAP de recorrência.

A variante main obteve a maior MAP de recorrência entre as variantes exploradas, 0,077557, com seis intervalos acima de zero ante S. Isoladamente, activity atingiu 0,076471. A atividade relativa do destino explica parte relevante do ganho observado nesse desfecho. A variante main também registrou a maior P20 de primeira coindexação, 33,050%, mas reduziu a média de acertos no topo 100 frente a S. A comparação entre orçamentos de revisão mostra por que convém especificar antecipadamente o objetivo do próximo teste.

## Inferência conjunta

Execute python simultaneous.py para os seis contrastes de MAP da primeira ligação contra S. O cálculo dá peso igual aos sete cortes e soma as contribuições centradas por consulta dentro de cada descritor de origem. Aplica variância robusta por grupo com 3.340 origens distintas e intervalos normais de Bonferroni simultâneos de 95%. A correção se restringe a essa família. Não cobre a exploração anterior ou dependência entre descritores diferentes que compartilham artigos.
