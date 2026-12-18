# Reprodução independente do marco de 5 milhões de registros (18/12/2026)

## Escopo e proveniência

- Edição anual PubMed 2026, prefixo contínuo dos lotes 1–167 (de 1.334 lotes na listagem verificada).
- Meta de 5.000.000 ultrapassada por ingestão de lotes completos: 5.010.000 registros confirmados no catálogo; 2.434.253 elegíveis (resumo utilizável, ano válido, sem marcação de retratação).
- Os registros sem resumo elegível permanecem no catálogo e não entram no índice de evidências.
- Revisão: ef013ddf34b8a5185ef8c65994decb81cda36ae926fb0a0b3d39188162751864.
- SHA-256 do manifesto dos nomes da baseline: 1bc4563684ff432738a9772fa0c708e32b51f20ff84ce31e5c652487f770ba85.
- A base de 1.020.000 registros recentes (lotes 1200–1233) permanece independente. Não somar populações sem deduplicação nem comparar qualidade científica como se fossem recortes equivalentes.
- Não é a baseline completa; atualizações diárias ainda não foram aplicadas.

## Ingestão real e recuperação de interrupção

| Sessão | Registros iniciais | Registros finais | Tempo de sessão (s) | Pico RSS do escritor (MiB) |
|---|---:|---:|---:|---:|
| Preparação inicial | 0 | 120.000 | 38,81 (conversão/aplicação; sem transferências) | 727,8 |
| Prefetch (um lote) | 120.000 | 840.000 | 244,77 | 1.116,0 |
| Staging com 4 workers | 840.000 | 3.510.000 | 454,52 (até último commit observado) | 1.294,3 |
| Retomada com 4 workers | 3.510.000 | 5.010.000 | 238,12 | 1.141,8 |

A interrupção do ambiente ocorreu após o lote 117. O catálogo persistiu e o controlador retomou no lote 118, verificando os arquivos preparados e o Parquet promovido antes da interrupção. O lote 119 reutilizou o Parquet já convertido. O último commit atingiu a meta; os poucos arquivos posteriores apenas preparados permanecem fora do catálogo, prontos para a expansão futura.

Armazenamento antes de indexar: catálogo DuckDB 3.213.635.584 bytes; Parquet de eventos confirmados 1.494.166.124 bytes; aproximadamente 4,71 GB dos dois componentes. O total da raiz (incluindo pequenos arquivos preparados, manifesto e estado) era 4.750.021.532 bytes.

Os tempos são medidos no executor Linux e não no MacBook/Docker. Os picos por worker (até 176 MiB) e escritor não são uma medida simultânea de memória total. O limite DuckDB de 1 GB refere-se aos buffers. O perfil padrão para o MacBook continua limitado a uma CPU/thread, com volume dedicado e proteções de disco. O modo de quatro workers foi usado apenas no executor.

Relatório agregado: [five-million-ingest-2026-12-18.json](five-million-ingest-2026-12-18.json).

## Indexação e gate de integridade

Gate aprovado (`gatePassed=true`). Os 167 Parquets comprometidos foram verificados, sem Parquets órfãos no diretório de eventos. Foram confirmados 5.010.000 PMIDs únicos, 49.710.854 associações artigo–MeSH, 269.790.405 eventos de coocorrência e a população exata de 2.434.253 PMIDs nos índices BM25 e LSA. Os quatro arquivos de índice passaram nas verificações de digest do manifesto selado.

- Tempo de construção: 381,98 s; pico RSS: 1.505,7 MiB.
- Tempo do gate: 18,071 s; pico RSS: 817,6 MiB.
- Tamanho total: 6.944.437.631 bytes (6,47 GiB), incluindo arquivos preparados não comprometidos; índice: 2.194.416.296 bytes (2,04 GiB).
- A reprodução executada no Linux é independente da [auditoria anterior](scale-5m-2026-12-18.json), que já estava publicada na mesma branch. Revisão do catálogo, todos os totais de integridade e os 167 registros de checksums dos lotes coincidem exatamente. Os digests do modelo LSA, os vetores e o array de PMIDs também coincidem. O digest do arquivo SQLite FTS difere, apesar de a população e os checksums internos de cada construção passarem; não se afirma reprodutibilidade byte a byte desse arquivo.
- [Relatório do gate da reprodução](five-million-reproduction-gate-2026-12-18.json).

O próximo marco inicia no lote 168. Esta raiz está no volume de 20 GiB do executor, com aproximadamente 4,72 GiB livres após o gate. Não há margem para autorizar a execução de 10M com novo índice selado, catálogo, Parquet, temporários e reserva. O wrapper existente permite retomar no mesmo diretório em um volume maior. No MacBook, o perfil padrão limita a CPU e os buffers; planejar um SSD externo e medir armazenamento e desempenho antes de ampliar para toda a baseline. A base antiga e todos os dados já ingeridos ficam preservados.

## Teste operacional de recuperação e descoberta

18 chamadas (três consultas fixas, três métodos, duas repetições) retornaram dez documentos elegíveis cada. As latências incluem recuperação e materialização dos resumos, não chamadas LLM. Medianas: BM25 0,3877 s, LSA 0,6729 s, híbrida 0,6592 s. Máximos: 3,4094 s, 2,2804 s e 0,8104 s respectivamente. O atlas retornou 1.200 nós e 12.000 arestas em 2,7575 s, com layout pré-existente, não layout recalculado. O processo atingiu 1.549,7 MiB RSS.

Duas buscas de descoberta com âncora fixa (Mitochondria e Inflammation) retornaram oito candidatos cada em 8,5097 s e 8,0859 s; o primeiro plano de cada busca foi revalidado sobre a mesma revisão. Exemplos de caminhos A–B–C: Mitochondria → Mitochondrial Proteins → Hyaluronan Receptors (suportes 145/40) e Inflammation → Acute-Phase Proteins → Lipopolysaccharide-Binding Protein (94/27). Cada plano apresenta 16 PMIDs distintos. São candidatos topológicos, não hipóteses biologicamente comprovadas.

[Resultados por consulta e caminho](five-million-reproduction-smoke-2026-12-18.json). Reexecutar com `python -m pipeline.knowledge_engine.scale_smoke --root DATA_DIR --out smoke.json` da raiz do projeto.

## Limites científicos

Este marco mede capacidade operacional, não novidade, fundamentação ou qualidade causal de hipóteses. Os primeiros lotes contêm muitos registros históricos sem resumo e não representam aleatoriamente a literatura atual. A avaliação científica deve usar recortes e cutoffs congelados, critérios previamente definidos e revisão humana cega.
