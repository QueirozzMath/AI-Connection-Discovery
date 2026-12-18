# Descoberta orientada pelo corpus — piloto operacional, 18/12/2026

A busca sobre o grafo da revisão atual usa caminhos simples de 2–4 arestas,
fanout 12, beam 32, shortlist 24, até 8 candidatos e até 3 caminhos por destino.
Exclui intermediários genéricos e hubs (percentil 90 de frequência elegível);
um endpoint deliberadamente escolhido pode ser hub. É busca aproximada.
Cada aresta precisa de ≥2 PMIDs elegíveis; L arestas requerem ≥L+1 PMIDs distintos
(até 8 materializados por aresta). Escore de aresta com e coindexações:
0,7(1−exp(−e/6))+0,3 max(0,NPMI). NPMI = ln(e N/(n_a n_b))/−ln(e/N),
onde N total elegível e n_a/n_b frequências elegíveis. Escore de caminho:
(0,65 mínimo + 0,35 média dos escores das arestas) × 0,9^(L−2).
Parâmetros heurísticos não calibrados; escore não é probabilidade.
Ausência direta significa zero coindexações no catálogo corrente até o corte,
incluindo registros não elegíveis no contador direto, não novidade científica.

Índice separado: 436.636 resumos até 2023, 20 mil de treinamento LSA,
64 dimensões int8. Aproximadamente 486 MB de arquivos, 79,44 s de construção,
pico RSS 1.440,4 MiB. Selado com hashes antes da comparação.
Corpus parcial, lotes 1200–1233 da edição 2026 concentrados em 2023–2024;
não aleatório nem representativo. MeSH corrente não constitui snapshot histórico.
Medições no Linux executor, não MacBook nem Docker.

Três âncoras fixadas, oito destinos por âncora; primeira opção por escore.
Somente após congelar a seleção, verificou-se coindexação elegível de 2024.

| Âncora | Caminho principal (MeSH) | Suporte por aresta | Escore | Tempo de busca |
|---|---|---|---:|---:|
| Oxidative Stress | Maze Learning → Spatial Learning | 13 / 6 | 0,654 | 1,231 s |
| Mitochondria | Mitochondrial Diseases → Acyl-CoA Dehydrogenase, Long-Chain | 40 / 4 | 0,606 | 0,955 s |
| Microbiota | Prebiotics → Inulin | 11 / 9 | 0,694 | 0,901 s |

7/24 destinos têm coindexação elegível em 2024 (4, 0, 3 por âncora), sem
controle de frequências, deduplicação de relações inversas ou avaliação de
hipótese. Apenas um dos três primeiros destinos reapareceu. Não é acurácia,
previsão validada ou novidade; verifica a separação temporal da pipeline.

12 execuções reais de recuperação (3 perguntas × 4 condições), seis consultas
por pergunta/modo, até cinco resumos por consulta, BM25 somente textual por
frases exatas, mesma revisão e índice. O modelo foi substituído explicitamente
por um stub vazio: zero chamadas LLM, cinco estágios instrumentados por execução,
nenhuma hipótese gerada. Texto adaptativo recorreu ao plano estático; resultados
adaptativos não são replicações independentes. O grafo orientou consultas,
sem receber artigos de suporte gratuitamente. A cobertura foi medida por
coincidência dos rótulos em título/resumo para ambos os métodos.

| Modo | PMIDs únicos somados por pergunta | Braços com ≥2 textos / 6 | Consultas com resultados / 18 | Mediana por pergunta |
|---|---:|---:|---:|---:|
| Texto estático | 50 | 2 | 15 | 0,573 s |
| Texto adaptativo (stub) | 50 | 2 | 15 | 0,551 s |
| Grafo estático | 20 | 3 | 10 | 0,162 s |
| Grafo adaptativo (stub) | 20 | 3 | 10 | 0,120 s |

A estrutura direcionou busca a alguns braços, mas retornou menos documentos
e deixou braços sem apoio textual. Rótulos MeSH (por exemplo nomes invertidos
de proteínas) nem sempre aparecem literalmente no resumo. Precisamos testar
sinônimos e normalização/semântica de forma simétrica, sem ajustar o piloto
retrospectivamente. Não se provou superioridade na geração de hipóteses.
Primeira execução com SQL de interseção demorou 41,912 s no caso textual de
estresse oxidativo; a consulta FTS única posterior levou 1,153 s nesse caso
(observação não controlada, sem ganho universal). Tempos incluem recuperação
e stub, não LLM.

## Reprodução

1. Construa um índice histórico com o módulo pipeline.knowledge_engine.search_index,
   passando --root /path/to/lake --cutoff 2023 --disk-budget-gb 15.
2. Congele caminhos com python -m pipeline.knowledge_engine.validate_discovery
   --root /path/to/lake --out /tmp/frozen.json.
3. Inicie a API com python -m pipeline.knowledge_engine.api --root /path/to/lake
   --port 8090 (defina MAP_API_TOKEN em ambos os terminais).
4. Execute MAP_API_URL=http://127.0.0.1:8090 node
   research/investigation/engine-benchmark.mjs /tmp/frozen.json /tmp/pilot.json
   --retrieval-only. Para a etapa científica, substitua --retrieval-only pelo
   nome fixo de um modelo local Ollama instalado. Os resultados private-runs
   e key ficam privados; apenas blind.json vai aos avaliadores independentes.

Dados: [candidatos e índice](discovery-2023-2026-12-18.json) e
[12 execuções de recuperação](discovery-retrieval-v2-2026-12-18.json).
A [roadmap](../ROADMAP.md) mantém expansão integral como marco obrigatório.
