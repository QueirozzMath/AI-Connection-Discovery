# Auditoria operacional — 18/12/2026

**Escopo:** recorte parcial da edição oficial PubMed 2026 (arquivos 1200–1210 de 1334).
Não é amostra aleatória nem validação científica de hipótese; as datas se referem à publicação
nos registros atuais e não às versões históricas da indexação MeSH. As medições foram feitas
em ambiente Linux de execução, não no MacBook Air. O corpus não é versionado no Git.

| Medição | Resultado |
|---|---:|
| PMIDs distintos | 330.000 |
| PMIDs com resumo elegível | 283.196 |
| Associações artigo–MeSH | 1.485.601 |
| Eventos de coocorrência | 5.749.123 |
| Linhas agregadas de pares por ano | 1.868.101 |
| Parquet/ZSTD | 207,0 MB |
| DuckDB | 632,0 MB |
| Pico RSS do último processo de ingestão (30 mil registros) | 554,9 MiB |
| Tempo de conversão e aplicação do último lote, sem download | 16,02 s |
| Pico RSS do processo de auditoria | 892,6 MiB |
| Grafo (1.200 vértices, 12.000 arestas) | 1,203 s; 444 KB JSON |
| Página de até 20 artigos | 0,299 s |
| Vizinhança | 0,040 s |
| Visão geral | 0,039 s |
| Pontes A–B–C (3 planos) | 0,481 s |
| Recuperação lexical/MeSH (5 artigos) | 7,380 s |
| Exportação do atlas derivado (3 arquivos de dados) | 2,09 MB |

Contagens de PMIDs únicos, contribuições anuais dos nós e pares, e contribuições elegíveis
foram conferidas com os registros de base. O teste positivo de pontes usa uma dupla
com alta coocorrência: verifica funcionamento e o piso bibliográfico, não novidade. A API
HTTP retornou 200 nas sete rotas, 401 sem token e 400 para intervalo inválido. Passaram
127 testes JavaScript e 11 Python (7 anteriores, 4 novos); TypeScript e build Vite/Nitro
concluídos. Docker Compose foi validado sintaticamente, não executado neste ambiente.

O relatório [JSON](validation-2026-12-18.json) contém hashes das fontes e arquivos Parquet,
revisão do catálogo, tempos e invariantes. Não contém resumos nem títulos.

## Reprodução

Instale as dependências conforme o [guia do motor](../../pipeline/knowledge_engine/README.md).
Use um diretório **novo** para reproduzir o recorte (não misture com baseline completo):

```bash
python -m pipeline.knowledge_engine.ingest --root /caminho/recorte --sync baseline --start-batch 1200 --max-files 11 --allow-gaps --disk-budget-gb 10
python -m pipeline.knowledge_engine.validate --root /caminho/recorte --out /tmp/ske-audit.json
python -m pipeline.knowledge_engine.validate_http --root /caminho/recorte --audit /tmp/ske-audit.json
python -m pipeline.knowledge_engine.export_atlas --root /caminho/recorte --out /tmp/ske-atlas
```

A listagem oficial poderá passar para outra edição; confirme os nomes, MD5 e SHA-256 do
relatório antes de comparar. A recuperação lexical de 7,38 s indica a próxima prioridade:
indexação lexical e filtragem de candidatos em escala de milhões. O atlas exportado só
inclui o subgrafo visível; ainda não há implantação pública, coordenadas globais refeitas,
shards para todos os conceitos ou benchmark de qualidade de hipóteses nesta nova base.
