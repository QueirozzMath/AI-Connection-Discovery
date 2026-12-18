# Corpus de um milhão — protocolo operacional (18/12/2026)

## Corpus e reprodução

Recorte parcial **não aleatório** da edição PubMed 2026: lotes 1200–1233 (34 de 1334).
A fase anterior importou os primeiros 11 desses lotes; esta retomou com 23 lotes adicionais.
O catálogo inteiro inclui registros elegíveis e não elegíveis para evidências; a busca indexada
contém somente artigos com ano conhecido, resumo suficiente e sem marcação de retratação/exclusão.
Não são 1,02 milhão de estudos independentes nem uma base representativa do PubMed inteiro.

Para criar um recorte novo em Docker (não misture com uma base que começa no lote 1):

```bash
# diretório de dados novo, caso não exista o recorte parcial anterior
export SKE_DATA_DIR="$PWD/pipeline/data/knowledge-engine-million"
mkdir -p "$SKE_DATA_DIR"
docker compose -f compose.knowledge-engine.yml --profile ingest --profile index --profile api build
# repetir 8 vezes para 32 lotes; depois executar com --max-files 2 para 34 lotes ao todo.
# Se já tem os 11 lotes da fase anterior, consulte --status após cada execução e ajuste
# o último --max-files para não ultrapassar o lote 1233.
SKE_CPU_LIMIT=1 SKE_THREADS=1 docker compose -f compose.knowledge-engine.yml --profile ingest run --rm ingest --sync baseline --start-batch 1200 --max-files 4 --allow-gaps --disk-budget-gb 15
# construir o índice em sessões curtas (repetir até finalizar) ou remover --max-batches:
SKE_CPU_LIMIT=1 SKE_THREADS=1 docker compose -f compose.knowledge-engine.yml --profile index run --rm index --disk-budget-gb 15 --max-batches 10
# após a ingestão e indexação, não antes:
export MAP_API_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
docker compose -f compose.knowledge-engine.yml --profile api up --build api
```

O serviço exige o mesmo `MAP_API_TOKEN` no servidor frontend, com `MAP_API_URL=http://127.0.0.1:8090`
e, para investigação, `INVESTIGATION_CORPUS=knowledge-engine`. Não divulgue o token.
Configure `INVESTIGATION_RETRIEVAL` como `lexical`, `hybrid`, `scan` ou `auto`.
Para recriar exatamente a edição 2026, consulte os hashes das fontes no relatório do catálogo;
a listagem NLM pode mudar quando uma nova edição for publicada.

## Protocolo

O teste operacional de recuperação usa 16 consultas fixas e três modos de busca: BM25, LSA e
RRF. O índice BM25 usa somente títulos e resumos; a matriz TF-IDF e o SVD também são apenas
textuais. O indicador de relevância é a presença do descritor MeSH da consulta no registro,
servindo somente como proxy incompleto. Os resultados não provam qualidade das hipóteses,
novidade ou verdade científica. Para medir recuperação ancorada, três pares fixos com suporte
bibliográfico são consultados pelo scan anterior e pelos novos modos textuais/ híbridos,
verificando que os documentos mantêm os filtros de pares e data. O tempo de busca pura não
inclui a materialização dos resumos; o tempo de evidências inclui essa materialização.

A primeira tentativa de construção integral usou uma junção e ordenação globais, o que
esgotou o limite de buffers de 1 GB do DuckDB antes de indexar os documentos. Corrigiu-se a
arquitetura para janelas de até 32.768 PMIDs e chunks de 4.096 documentos, preservando o
modelo já treinado e mantendo 1 GB de buffers. Isso elimina a necessidade de materializar
uma junção global de todos os textos. O modelo de 64 dimensões usa até 20.000 resumos de
treinamento selecionados deterministicamente, com vetores int8 e busca em blocos de 8.192.

Os resultados são medidos no Linux executor, não no MacBook nem em Docker Desktop.
Docker foi configurado e o YAML analisado, mas o executor não possui Docker funcional.
O teste visual no Chromium local não pôde ser executado porque o binário instalado estava
incompleto; a compilação do frontend e a integração HTTP foram testadas. Nenhuma publicação
pública do corpus, dos índices ou do Site foi feita. Os arquivos de dados não entram no Git.

## Resultados confirmados da ingestão e construção dos índices

| Medição | Resultado |
|---|---:|
| PMIDs únicos | 1.020.000 |
| Resumos elegíveis / indexados | 882.227 |
| Associações artigo–MeSH | 5.024.826 |
| Eventos de pares | 20.833.541 |
| Eventos de pares elegíveis | 19.986.052 |
| Parquet | 647.802.599 bytes |
| DuckDB | 1.975.267.328 bytes |
| Índice FTS5 e MeSH | 901.500.928 bytes |
| Vetores int8 (64 dimensões) | 56.462.656 bytes |
| Modelo + identificadores | 24.097.816 bytes |
| Total de dados e índice | 3.605.131.327 bytes (~3,61 GB) |
| Últimos 23 lotes, conversão e aplicação (sem transferências) | 369,21 s |
| Pico RSS da expansão | 2.082,6 MiB |
| Treinamento LSA | 4,24 s |
| Construção retomada (pós-treinamento, sem inferência externa) | 164,75 s |
| Pico RSS da construção retomada | 1.476,6 MiB |
| Pico RSS da auditoria do catálogo | 2.190,6 MiB |
| Grafo de 1.200 nós e 12.000 arestas | 1,510 s |
| Pontes A–B–C | 0,744 s |

Os resultados completos de integridade, a lista de fontes e hashes e os tempos por lote
estão em [million-catalog-2026-12-18.json](million-catalog-2026-12-18.json).
As medidas de RSS são picos dos processos nativos, não memória total do sistema. Não incluem
a sobrecarga da VM Docker Desktop. Nenhuma API paga ou GPU foi utilizada.

## Benchmark de recuperação no corpus ampliado

16 consultas com descritor MeSH inequívoco e ao menos um positivo no corpus. Métricas macro
(uma consulta = um peso); `P@20` usa o descritor como rótulo parcial e denomina 20 mesmo se
menos documentos retornarem. `nDCG@20` usa relevância binária. Os tempos são da busca pura,
sem transferência ou materialização dos resumos.

| Recuperação textual independente | Média P@20 (proxy) | Média nDCG@20 | Mediana de busca |
|---|---:|---:|---:|
| BM25 | 0,6219 | 0,6343 | 0,0195 s |
| LSA | 0,5531 | 0,5453 | 0,1657 s |
| RRF BM25 + LSA | 0,5781 | 0,5993 | 0,1848 s |

Neste pequeno conjunto, BM25 foi superior ao LSA e à fusão. Por isso BM25 foi selecionado
como padrão conservador (`auto` com índice disponível e modo inicial da aba de artigos).
LSA/híbrido permanecem explícitos para exploração e experimentos. Não se inferiu vantagem
semântica universal, nem superioridade na geração de hipóteses. O modelo de 64 dimensões
explicou 6,69% da variância da matriz de treinamento; pode perder associações raras.
A próxima comparação deve incluir consultas parafraseadas, sinônimos, mecanismos,
conceitos raros e avaliação humana, sem otimizar parâmetros neste mesmo conjunto.

| Par ancorado | Scan anterior | BM25 indexado | Híbrido indexado |
|---|---:|---:|---:|
| Oxidative stress / Mitochondria | 20,1934 s | 3,7475 s | 3,6189 s |
| Type 2 diabetes / Obesity | 19,2448 s | 7,5035 s | 7,3030 s |
| Microbiota / Inflammation | 19,1384 s | 3,8237 s | 3,7562 s |
| **Mediana** | **19,2448 s** | **3,8237 s** | **3,7562 s** |

Todas as nove consultas retornaram cinco artigos que passaram pelos filtros de termos e
data; não é prova de validade causal. A mediana híbrida foi ~5,12 vezes mais rápida que
scan (aprox. 80,5% de redução de latência), mantendo-se um gargalo de 3–7 s na recuperação
ancorada. Comparação observacional em ordem fixa, não teste estatístico de desempenho.
A auditoria confirmou contagem de documentos e SHA-256 dos quatro artefatos do índice.
Resultados por consulta, método, tempo e smoke test HTTP estão em
[million-search-2026-12-18.json](million-search-2026-12-18.json).

A API respondeu 200 às buscas textual, semântica, híbrida e às evidências ancoradas;
401 sem autenticação, 400 para consulta inválida e 503 para ano sem índice correspondente.
