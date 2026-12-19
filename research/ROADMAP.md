# Roadmap científico e operacional — AI Connection Discovery (ICML 2027)

Objetivo: testar se a estrutura de um grafo orienta agentes na geração de hipóteses
mais novas e fundamentadas que recuperação exclusivamente textual.

| Marco | Estado em 18/12/2026 | Próximo critério |
|---|---|---|
| P0: caminhos multi-etapas, evidência rastreável, investigação adaptativa, crítica e benchmark controlado | Implementações experimentais e primeiro benchmark técnico | Avaliação independente das hipóteses |
| Motor DuckDB/Parquet, ingestão retomável, Docker | Implementado | Medir no MacBook Air de 16 GB |
| Corpus inicial de 1 milhão e índices textual/semântico | 1.020.000 registros, 882.227 resumos elegíveis | Auditoria do recorte parcial, não aleatório |
| Descoberta aberta/fechada no grafo do motor e os quatro modos dos agentes | Implementada; piloto de recuperação em três perguntas | Cobertura textual dos braços, sinônimos, modelo local e avaliação cega |
| **Expansão para 5 milhões** | **Concluída com 5.010.000 PMIDs únicos, índices selados e auditoria aprovada** | Retomar a expansão a partir do lote 168 |
| Expansão para 10 milhões | Pendente | Medir gargalos não lineares; avaliar agregações e índice por partições |
| PubMed completo | Pendente, requisito permanente | Baseline NLM completa (todos os lotes), atualizações/exclusões, auditoria |
| Acesso público | Pendente | API e armazenamento institucional/objeto; atlas compacto multinível |
| ICML 2027 | Pesquisa em curso | Amostra pré-definida, ablações, seeds, avaliação humana cega e incerteza |

## Ordem e gates

Validar com a base atual, congelar o protocolo e executar a expansão em paralelo com
avaliação científica. **Não adiar indefinidamente a expansão:** após este piloto,
priorizar 5M, depois 10M e a baseline completa. A avaliação cega é paralela, não
pré-requisito para começar a importar lotes.

### Gate de escala 5M, 10M e completo

1. Em uma nova raiz de dados, iniciar a importação no lote 1; o recorte atual
   começa no lote 1200 e não pode ser complementado retroativamente no mesmo
   catálogo. A edição 2026 documentada contém 1.334 lotes; só 34 foram importados.
   Contar registros únicos e elegíveis após cada bloco.
2. Usar volumes persistentes, Parquet ZSTD, DuckDB, limites de threads, buffers,
   espaço livre e temporários; validar integridade, retomada e idempotência.
   Manter catálogo/índice anterior até selar nova revisão; não reconstruir por arquivo.
3. Medir espaço, pico RSS, throughput, p50/p95, cobertura e disponibilidade.
   Meta inicial: um processo pesado por vez, 1–2 threads, 1 GB de buffers DuckDB,
   container até 4 GiB mais overhead Docker. Não são limites absolutos de RSS.
   Testar responsividade no MacBook; revisar partições se metas falharem.
4. Projetar espaço a partir de 5M, sem assumir escala linear. 1,02M ocupa ~3,61 GB
   mais ~0,49 GB de índice de 2023 e temporários. Para baseline integral planejar
   SSD externo/servidor com centenas de GB livres (por exemplo 500 GB como ponto
   inicial a verificar, não garantia). Reservar margem para raws e spills.
   Não inserir corpus/índices no Git.
5. Aplicar updates e deletes oficiais na ordem; tratar explicitamente documentos
   sem resumo, livros (fora do baseline XML) e outras exclusões.
   Versionar resultados. Acesso público via API e atlas paginado, não upload
   indiscriminado de textos/índices; revisar licenças e capacidade.

### Gate científico (paralelo)

- Descoberta de destinos (A→?) e hipótese condicional ao par (A,C) são tarefas
  diferentes. Estudar seleção de destinos em separado e escolher também pares
  independentes, evitando atribuir seleção graph-guided à geração condicional.
- As quatro condições texto/estrutura × estático/adaptativo utilizam mesmo
  índice temporal e orçamento. Normalizar sinônimos consistentemente,
  comparar recuperação semântica e congelar decisões antes do teste.
- O piloto 2023 usa MeSH/registros correntes e não snapshots de 2023 ou LLM
  anterior a 2024. Coindexação posterior é proxy incompleto, não descoberta
  validada. Julgar novidade, fundamentação, testabilidade e utilidade por
  avaliação humana cega com fontes/contraditórios e concordância.
- Registrar seed, modelo, erros/abstenções, custo, tokens, latência,
  subconjuntos raros/frequentes e sensibilidade ao tamanho do corpus.

[Auditoria do milhão](knowledge-engine/million-validation-notes.md) •
[Piloto de integração](knowledge-engine/discovery-validation-notes.md).

## Execução do marco de escala

O controlador `pipeline.knowledge_engine.scale` permite metas de registros, sessões
limitadas, proteção de disco, manifestação de edição fixada, e staging paralelo
opcional em servidor. O wrapper `tools/knowledge-engine/grow-milestone.sh` usa
Docker com perfis de baixo consumo por padrão; só cria o índice depois de atingir a
meta. A aprovação de escala requer o resultado de `scale_gate` com `gatePassed=true`,
não somente a existência de uma branch ou a contagem registrada no log.
A base recente anterior permanece separada para a avaliação científica.

### Validação do marco de 5 milhões

A execução em Linux importou os lotes 1 a 167 da edição 2026. A auditoria verificou
5.010.000 PMIDs únicos, 49.710.854 associações artigo–MeSH e a correspondência
exata dos 2.434.253 documentos elegíveis com os índices textual e semântico.
O catálogo, os arquivos intermediários e os índices somaram 6,46 GiB após a
auditoria. A construção dos índices levou 369,8 segundos.

Os registros do recorte foram publicados entre 1962 e 1993, com mediana em 1986.
O marco mede a escalabilidade da infraestrutura. O protocolo da ICML deve usar
um corpus que cubra o corte temporal de cada experimento.

O teste HTTP aprovou as buscas BM25, LSA e híbrida. Das 16 consultas planejadas,
13 tinham um rótulo MeSH inequívoco e resultados positivos na base. Nessa amostra,
a busca BM25 levou 23 ms na mediana e 302 ms no percentil 95. O rótulo MeSH serve
como aproximação de relevância para esse teste de recuperação.

A importação parou após o lote 70 devido a um HTTP 503. A correção recuperou
o lote 71 mediante requisição de intervalo ao NLM com verificação do checksum
oficial. A sessão retomou no mesmo catálogo com três processos de preparação.
[Auditoria e métricas do marco](knowledge-engine/scale-5m-2026-12-18.json).

O marco de 10 milhões retoma a edição 2026 no lote 168. Depois dele, o plano
prevê completar os 1.334 lotes da baseline e aplicar as atualizações e exclusões
do NLM na ordem oficial.

Reprodução independente do mesmo recorte: [notas e medições](knowledge-engine/five-million-validation-notes.md). O gate passou novamente; os totais, a revisão, os checksums dos lotes e os vetores são idênticos. O teste de consultas e caminhos também passou.

### Pré-diagnóstico do marco de 10 milhões

O comando somente-leitura `python -m pipeline.knowledge_engine.capacity --root DATA_DIR --audit DATA_DIR/scale-gate.json --target-records 10000000 --strict` estima espaço com base na revisão auditada, preservando os índices antigos. Para o MacBook, os valores padrão são orçamento de 40 GiB da raiz, 15 GiB de reserva livre, 4 GiB de temporários, crescimento de 2× no custo por novo registro e 1,5× por documento indexado; assume todos os novos registros elegíveis. São cenários de planejamento, não garantias: os limites por lote continuam ativos. A execução medida em 18/12/2026 não dispõe de espaço compatível. Ver [relatório de capacidade](knowledge-engine/ten-million-capacity-2026-12-18.json). Retomar no lote 168 em volume maior, sem apagar a base recente nem a auditoria anterior.

Em Docker (com o relatório do gate na raiz de dados), executar:
```bash
export SKE_DATA_DIR="/Volumes/SSD/knowledge-engine"
docker compose -f compose.knowledge-engine.yml --profile scale run --rm --entrypoint python scale -m pipeline.knowledge_engine.capacity --root /data --audit /data/scale-gate.json --target-records 10000000 --strict
bash tools/knowledge-engine/grow-milestone.sh "$SKE_DATA_DIR" 10000000 2026
```
Se mover um catálogo existente, desligar os escritores e a API, copiar integralmente o diretório de dados (incluindo manifesto, catálogo, Parquets e índices) para o volume dedicado, verificar o gate no destino antes de remover a cópia original. Em volume vazio, a ingestão inicia no primeiro lote.
