# O que a idade das pontes acrescenta à descoberta por literatura desconexa?

**O resultado mais forte é uma comparação controlada.** Atribuir pesos maiores a artigos recentes melhora o ranking de conexões. Um modelo que conhece as contagens históricas de cada aresta e a atividade recente total de cada nó recupera 92,2% do ganho médio de MAP da ponderação temporal. As datas específicas das ligações ainda acrescentam um sinal menor. A hipótese sobre descobertas históricas teve outro resultado. O padrão de RA baixo não se repetiu de forma consistente.

## Base e desenho

A projeção usa a [base anual do PubMed](https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/) e os [incrementos oficiais](https://ftp.ncbi.nlm.nih.gov/pubmed/updatefiles/) até o lote 1779 de 26/12/2026. O manifesto registra os 1.779 arquivos. Foram processadas 48.945.877 operações. Restaram 41.602.821 registros ativos, dos quais 33.959.427 tinham descritores. Foram excluídos 25.948 registros marcados como publicações retratadas, 28.053 por datas inválidas ou insuficientes e 42.568 que ficaram sem termos válidos. O grafo utiliza 33.862.858 artigos e 325.764.077 incidências. Nenhuma conclusão se baseia na amostra de 105.051 artigos.

Adotamos o ano mais tardio entre publicação, registro MEDLINE e conclusão. Exigimos o ano de publicação e pelo menos um dos outros. Excluímos 26.303.697 atribuições de termos que só foram introduzidos depois da disponibilidade estimada. Alterações posteriores em termos já existentes e exclusões retrospectivas continuam possíveis. Os dados são completos quanto à distribuição processada, com cobertura analítica condicionada à indexação e aos filtros.

Em 1997, 2001, 2005, 2009, 2013, 2017 e 2021 sorteamos 512 descritores de origem por corte entre os que tinham pelo menos 12 PMIDs. Para cada origem avaliamos todos os destinos ativos sem ligação anterior e com alguma ponte sustentada por dois PMIDs em cada braço. O desfecho principal foi a primeira coindexação nos quatro anos seguintes. O secundário exigiu dois anos distintos com artigo sem o tipo exato Review. O período final vai até 2025 para evitar um ano incompleto. A base inclui 2026 para resolução das revisões.

Das 74.377.288 avaliações direcionadas, 1.070.665 tiveram primeira coindexação e 146.300 satisfizeram o critério secundário. A mesma dupla pode reaparecer em cortes ou direções diferentes. A MAP pondera igualmente as consultas com positivos dentro do corte e depois os cortes. Foram 3.537 consultas válidas para o primeiro desfecho e 3.266 para o segundo, de 3.584. A precisão nos 20 primeiros inclui consultas sem positivos.

## Qual modelo funciona?

| Escore | MAP de primeira coindexação | Precisão nos 20 primeiros | MAP de recorrência |
|---|---:|---:|---:|
| Adamic–Adar | 0,09355 | 25,10% | 0,04100 |
| RA | 0,10412 | 26,77% | 0,04691 |
| H | 0,12779 | 32,21% | 0,07260 |
| W0 | 0,09924 | 23,47% | 0,04440 |
| Q | 0,12186 | 28,05% | 0,06229 |
| W4 | 0,12378 | 28,51% | 0,06384 |

H multiplica RA pela média geométrica das atividades normalizadas dos extremos. Cada atividade é a média de 2 elevado a menos idade do artigo dividida por quatro. A atividade da origem é constante dentro da consulta. Basta ordenar por RA vezes a raiz da atividade do destino. H ganhou em sete cortes, com intervalos pareados por consulta acima de zero nos sete. A diferença média foi 0,02368, ou 22,7% em termos relativos. É uma referência simples para o projeto.

Para a contribuição metodológica, N contém contagens de coindexação e M aplica meia-vida de quatro anos a cada artigo. Construímos Q pela projeção de mínima divergência de N com somas de linhas iguais às de M e zeros preservados. Para as três matrizes usamos a mesma soma de produtos dos pesos nos braços divididos pela força do intermediário, com piso um. Esse procedimento produz W0, escore Q e W4. O artigo demonstra a propriedade dos ciclos pares e descreve o algoritmo. O erro relativo máximo das margens foi inferior a 0,00001 em todos os cortes.

A fração recuperada é (MAP de Q − MAP de W0)/(MAP de W4 − MAP de W0), calculada com médias não arredondadas. Deu 92,2% para primeira coindexação e 92,0% para recorrência. A fração por corte no primeiro desfecho variou de 81,2% a 97,5%. É uma comparação descritiva dependente do modelo de referência. Não mede percentual causal nem variância explicada. A vantagem de W4 sobre Q foi positiva em sete cortes, com intervalo de 95% acima de zero em quatro. Remover um corte de cada vez deixou o ganho entre 0,00177 e 0,00212.

No modelo supervisionado com árvores, acrescentar W4 a dez atributos incluindo Q e W0 elevou a MAP de 0,14100 para 0,14563 nos seis cortes com treino anterior, com intervalos positivos nos seis. A precisão nos 20 primeiros passou de 34,43% a 35,07%. Os ganhos são modestos em magnitude. Os intervalos reamostram consultas, não corpora, e não foram corrigidos para múltiplas hipóteses.

No teste adicional mais exigente, incluímos H nos dois modelos. Acrescentar W4 elevou a MAP de 0,14341 para 0,14645. Os seis intervalos de 95% ficaram acima de zero. A precisão entre os 20 primeiros aumentou de 35,16% para 35,26%, cerca de um acerto adicional por mil destinos examinados. O ganho geral de ranking tem pouco efeito no topo da lista nessa comparação.

## O que precede os trabalhos de referência?

A Fundação Lasker fornece bibliografias de contribuições premiadas, incluindo antecedentes e trabalhos posteriores. Foram identificados 487 artigos distintos em 65 páginas. Dos 352 desde 1985, 303 permitiram pareamento com 2.873 controles únicos do mesmo periódico e ano, com diferença máxima de dois descritores. Houve 2.956 pareamentos em 59 grupos. Os 30 casos Nobel formam uma segunda comparação com 553 controles únicos após exclusões. As regras de seleção diferem, por isso os conjuntos não foram agregados.

| Medida | Lasker | Controles | Diferença e intervalo de 95% |
|---|---:|---:|---:|
| Ramos principais | 5,15 | 5,12 | +0,03 [−0,14 a +0,22] |
| Fração de pares elegíveis | 3,22% | 3,42% | −0,20 pp [−0,84 a +0,43] |
| Vizinhos comuns | 929 | 855 | +75 [−19 a +172] |
| Pontes com suporte duplo | 473 | 428 | +45 [−10 a +102] |
| RA | 0,2569 | 0,2308 | +0,0261 [−0,0028 a +0,0557] |

Para vizinhança, comparamos as medianas dos pares elegíveis em cada artigo e a média de seus controles. Somente 204 casos Lasker e 23 Nobel permitiram essa comparação. Foram feitas dez mil reamostragens por grupo de premiação. Nos casos Nobel, a diferença de RA foi −0,0137 [−0,0479 a +0,0294]. Com contagem idêntica de descritores ela mudou para +0,0049. Em Lasker, H teve diferença de +0,0136, que perdeu precisão após ajuste pelo tamanho do artigo, pela frequência histórica e pela presença de termos raros. O intervalo ajustado de −0,0008 a +0,0262 inclui zero.

**Não há base para uma lei geral de RA reduzido em descobertas.** A hipótese sobre o valor preditivo da recência recebeu apoio. O objetivo supervisionado continua sendo coindexação. Artigos de referência precisam de anotação cega dos pares responsáveis pela contribuição central para sustentar uma alegação sobre descoberta.

## Posição para o ICML

A revisão dirigida encontrou precedentes de RA temporal e predição de links ponderada. O argumento de pesquisa mais defensável é testar quanto do ganho permanece quando a força recente de cada descritor é preservada. A projeção de informação é uma técnica estabelecida. O uso específico desse controle em LBD e o resultado de escala são candidatos a contribuição, com prioridade bibliográfica ainda aberta. As [análises complementares](README.md) incluem versões de 2026, dois modelos neurais temporais, citações normalizadas e um manuscrito no estilo ICML 2027.
