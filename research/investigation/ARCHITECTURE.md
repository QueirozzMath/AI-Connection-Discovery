# AI Connection Discovery — investigação adaptativa de mecanismos (P0)

**Status:** implementação experimental; não são resultados de descoberta científica.
Base: `main@330fb602c26eb4b14252b126b70d8029cb019208`. A branch Agentes de setembro não contém a política de evidências de dezembro. O fluxo original A–B–C permanece intacto; o painel experimental é uma ação separada na página Agentes.

## 1. Pergunta de pesquisa e trabalhos relacionados

A exploração adaptativa de caminhos e subgrafos científicos melhora o rendimento de hipóteses novas, fundamentadas e testáveis por consulta de literatura, comparada com um agente textual iterativo e uma exploração gráfica fixa?

| Referência | Mecanismo examinado | Decisão implementada |
|---|---|---|
| [THGAgents, IJCAI 2026](https://ijcai.org/proceedings/2026/776) | Extração de relações com fonte; busca em profundidade podada por escore do LLM e penalidade de nós/ramificações; gerador e revisor | Preservar IDs MeSH, criar afirmações tipadas com PMID e trecho exato, decompor em subgrafos candidatos; usar política determinística de lacunas em lugar de notas subjetivas de LLM para busca. Não reproduz o algoritmo LLM-DFS. |
| [HypoKG, EMNLP Findings 2026](https://aclanthology.org/2026.findings-emnlp.1376/) | Caminhos bioquímicos completos vs extremos; avaliação da proporcionalidade da evidência; controle por embaralhamento | Comparar grafo/texto e planejamentos fixo/adaptativo; prever controle adicional de dossiê idêntico, sem estrutura. O fatorial atual não isola sozinho a apresentação estrutural. |
| [BioDisco, IJCAI 2026](https://ijcai.org/proceedings/2026/752) | Recuperação dual, refinamento e avaliação temporal/humana | Dossiê revisado após cada consulta ativa, revisão separada; julgamento humano às cegas. |
| [PiEvo, ICML 2026](https://proceedings.mlr.press/v306/pu26a.html) | GP por princípio, crenças sobre princípios, seleção BALD aproximada por Monte Carlo da redução de entropia, candidatos não testados ao longo do histórico | Seleção ativa por gargalo compartilhado e capacidade discriminante. Não afirmar ganho de informação em bits nem usar posterior sem calibrar verossimilhanças. |
| [POPPER, ICML 2025](https://proceedings.mlr.press/v267/huang25n.html) | Proposição de testes com verificação de relevância, execução e acumulação de e-values sob pressupostos estatísticos | Falsificador explícito, alternativa, comparador e desfecho; segunda chamada ao LLM para crítica. Não executa experimentos ou produz e-values/p-values. |
| [FIRE-Bench, ICML 2026](https://proceedings.mlr.press/v306/wang26d.html) | Redescoberta de resultados verificáveis | Preparação de casos temporais e dossiê congelado. A validação experimental dos resultados ainda deve ser acrescentada. |
| [PubTator 3.0, NAR 2024](https://pubmed.ncbi.nlm.nih.gov/38410657/) | Entidades normalizadas e busca por relações | Motivação para futura fonte independente de relações. Atualmente a camada semântica é extraída por LLM de resumos; não consulta PubTator, SemMedDB ou texto completo. |

### Auditoria de código de referência

Arquivos lidos para desenho (código próprio em TypeScript, sem copiar ou executar código externo):

- [THGAgents/Agents/Path_extraction/penalty.py](https://github.com/yangCode-res/THGAgents/blob/main/Agents/Path_extraction/penalty.py) (blob 5665333cabf56939c183a6b52abd0e514047014f): busca guarda melhor caminho por escore acumulado; penaliza ramos sem sucessores; avalia vizinhos em lote por modelo. A seleção proposta não usa confiança numérica do LLM.
- [THGAgents/Agents/Causal_extraction/index.py](https://github.com/yangCode-res/THGAgents/blob/main/Agents/Causal_extraction/index.py) (d5770863857c1ada5d6e287f9e8cd743eb617f2f): avaliação de relações por subgrafo, normalização de direção e fontes, persistência.
- [THGAgents/Agents/ReflectionAgent/index.py](https://github.com/yangCode-res/THGAgents/blob/main/Agents/ReflectionAgent/index.py) (bb5cd049e9466682223140624f97f5cba21c2a04): rubricagem e crítica de hipótese.
- [PiEvo/pievo/group/evolveflow.py](https://github.com/amair-lab/PiEvo/blob/main/pievo/group/evolveflow.py) (4e1d61206ac35512ddeefdd0fbfa848580478d38): balanço exploração/otimização, amostragem de desfechos e entropia posterior hipotética (`_estimate_information_gain_bald`).
- [PiEvo/pievo/agents/experiment.py](https://github.com/amair-lab/PiEvo/blob/main/pievo/agents/experiment.py) (85ae0b1960b2df5c26507fe89328a1b4751e7479): recuperação e deduplicação de candidatos não testados no histórico.
- [POPPER/popper/agent.py](https://github.com/snap-stanford/POPPER/blob/main/popper/agent.py) (7d4652f3dd5e32801530797be5643b1d6c1b8e6d): relevância do teste, tratamento de falha na implementação, e-value com calibrador e limiar sequencial.
- [POPPER/popper/benchmark.py](https://github.com/snap-stanford/POPPER/blob/main/popper/benchmark.py) (2b76d3317774495ff2e33fe56d59faf132e7edec): separa exemplos, resposta e avaliação.

Os outros artigos orientam o protocolo pela metodologia publicada; não foram reproduzidos nem tiveram toda a implementação auditada. Nenhuma afirmação de primazia é feita.

## 2. Representação

Dado o corte T, um par (a,c) de descritores, e até três caminhos simples preexistentes de 2–4 arestas, P = {p₁,...,pₖ}:

- **Camada de candidatos bibliométricos:** U = união das arestas não direcionadas dos caminhos MeSH. Um braço é indexado por IDs de descritores, não por texto livre. A construção usa o algoritmo existente `planEvidence` e o corpus do corte; o servidor verifica forma, âncoras, consistência dos IDs e a evidência textual, mas não recalcula o corpus do cliente. No benchmark os planos vêm dos arquivos congelados.
- **Camada semântica:** afirmação (u, relação, v, posição, contexto, e). A relação é orientada quando documentada; classes: activates, inhibits, increases, decreases, associates, other. Posição: suporta/refuta/incerto com relação à afirmação. Contexto: espécie, tecido, condição, literal ou unknown. Uma associação não implica causalidade.
- **Camada documental:** e = (PMID, ano, título, resumo, trecho literal, consulta). Arestas partilhadas não duplicam consultas. PMIDs são deduplicados, artigos retratados/sem resumo utilizável/futuros excluídos, e ambos os conceitos de um braço devem constar do título/resumo (incluindo aliases) ou MeSH do registro. O trecho é validado contra o segmento realmente enviado ao modelo.
- **Camada epistêmica:** identificação de evidências usadas por cada hipótese, tensões potenciais e lacunas. Tensão compara afirmações da mesma relação (apoio/refutação) ou sinais opostos na mesma orientação de braços, com PMIDs diferentes. Marcamos contexto exatamente coincidente e informado ou diferente/desconhecido; nem coincidência literal comprova comparabilidade. Nenhuma probabilidade de verdade calculada.
- Ontologia MeSH e rede de coocorrências completas continuam no aplicativo original; o subgrafo experimental leva os descritores e aliases, não replica toda a hierarquia ontológica.

O piso bibliográfico para um subgrafo S é |D(e)| >= 2 para todo braço e, e |união D(e)| >= |E(S)|+1, onde D(e) são PMIDs válidos daquela consulta. Não demonstra replicação independente, qualidade metodológica ou verdade da cadeia. O gerador precisa também selecionar uma observação de suporte por braço. Lacunas de direção/mecanismo/contexto continuam explícitas; não inferir transitividade causal.

## 3. Portfólio e aquisição ativa

Portfólio: cada caminho individual e, se houver mais de um caminho, sua união. A união é uma estrutura candidata complementar/concorrente, não necessariamente uma DAG causal. Cada hipótese textual aponta a um candidato e a observações com trechos. Na primeira versão até 3 propostas, duplicatas textuais exatas são rejeitadas. A diversidade mecanística precisa de adjudicação humana.

Para braço e, sejam s(e) e r(e) os números de PMIDs com afirmações extraídas de apoio/refutação, d(e) o número de caminhos candidatos que passam pelo braço, k o total de caminhos, m(e) a deficiência do piso de dois PMIDs (0/1) e t(e) a presença de tensão (0/1). A política implementada usa

```
u(e) = 1/(1+s(e)+r(e)) + (2 min(s,r)/(s+r) se s+r>0, senão 0) + t(e)
score(e) = u(e) * [d(e) + d(e)*(k-d(e))/max(1,k)] + m(e)
```

O primeiro termo privilegia lacunas; o segundo e t(e) tornam desacordos relevantes; d representa cobertura de hipóteses e d(k-d)/k, uma aproximação da capacidade de separar caminhos que dependem ou não da aresta. O custo nominal é uma consulta. O escore não é uma probabilidade nem um ganho informacional calibrado. Counts não indicam independência de estudos. Múltiplas citações do mesmo PMID não incrementam s/r.

Em cada ciclo escolhe-se o braço mais bem classificado ainda com uma consulta elegível inédita (sem consultas repetidas por tipo e termos). Para um braço novo, busca A e B; para um já examinado, procura termos de contraevidência; depois busca ampla nesse braço. Uma busca ampla de braço exige os dois conceitos; ampla textual pode usar OR. Se todos estiverem exauridos, segue a ordem fixa. Atualizar após **cada** consulta ativa. As buscas podem não recuperar novas evidências; isso não demonstra ausência na literatura.

Extensão teórica: estimar I(H; Rq | E)/c(q) com probabilidades calibradas sobre possíveis resultados da investigação, e comparar essa política com a heurística atual. Esse cálculo não está implementado nem foi validado.

## 4. Arquitetura executável

```mermaid
flowchart TD
    A["Par MeSH + corte + caminhos da rede existente"] --> B["4 consultas iniciais (grafo ou texto)"]
    B --> C["LLM: observações, trechos, relações"]
    C --> D["Validação de PMID, trecho, contexto e braço"]
    D --> E{"Política fixa ou adaptativa"}
    E --> F["Nova consulta (2 ciclos)"]
    F --> G["Atualização do dossiê"]
    G --> E
    G --> H["Gerador: até 3 hipóteses, alternativas e falsificadores"]
    H --> I["Revisor em chamada separada"]
    I --> J["Propostas exploratórias ou insuficiência + log JSON"]
```

Cinco etapas lógicas de IA (extração inicial, extração após cada uma das duas consultas, geração, crítica). Se o modelo falhar, a execução falha sem inventar resultados; o painel preserva o último resultado. A crítica é uma chamada distinta, não um avaliador humano ou modelo necessariamente diferente. A revisão marca exploratory/revise/insufficient; não declara descoberta confirmada. Não executamos código gerado pelo modelo.

A UI reutiliza configurações de provedor existentes; não introduz infraestrutura paga ou credenciais novas. Modo gratuito continua sujeito a limites e roteamento disponível; modelos/fornecedores/tentativas são registrados. Um fluxo pode demorar alguns minutos; implantação com limite de tempo curto deve migrar para tarefas assíncronas. A exportação JSON contém resumos, consultas, observações, hipóteses, revisão e modelos, sem chaves. Os últimos resultados de até cinco seleções ficam na sessão desta aba; o fluxo e a persistência antigos não mudam.

## 5. Experimento fatorial

| Condição | Apresentação/recuperação | Política |
|---|---|---|
| text-static | endpoints, resumos e observações (sem caminhos) | consultas pré-definidas |
| text-adaptive | endpoints, resumos e observações (sem caminhos) | LLM sugere novas consultas a cada ciclo |
| graph-static | subgrafo de candidatos e afirmações | braços na ordem fixa |
| graph-adaptive | mesmo subgrafo inicial e afirmações | escore de incerteza/cobertura/discriminação |

**Orçamento:** 4 consultas iniciais + 2 novas, até 5 artigos por consulta, até 2400 caracteres de resumo por artigo na extração, até 3 hipóteses, 5 etapas lógicas. O contexto cumulativo pode variar e não equivale a igualdade de tokens. A API PubMed pode reintentar e o roteador gratuito pode trocar modelo; o log inclui consultas, tentativas, modelos e caracteres; o benchmark local registra também tokens quando reportados pelo Ollama. No benchmark fatorial, mesmo corpus congelado, BM25, modelo local e seed em todos os braços. Não confundir execução ao vivo com benchmark reprodutível. A avaliação descarta unidades pareadas incompletas/erros/modelos divergentes ou retries, mas relata os descartes; reportar também taxa de falhas por modo.

Desfecho primário proposto: número de hipóteses não duplicadas por consulta com notas médias >=4/5 em novidade, fundamentação e testabilidade, com >=2 avaliadores humanos cegos. Interesse 1–5 é secundário. Os candidatos sem saída valem rendimento zero; falha técnica é marcada separadamente. Uma hipótese insuficiente pelo LLM não deve ser apresentada como recomendação de ação científica. O juiz humano pode reavaliar todas as propostas para análise.

Interação: (Y_graph,adaptive − Y_graph,static) − (Y_text,adaptive − Y_text,static), pareada por tarefa/seed. O script calcula estimativas pontuais, não testes de hipótese. Para artigo: pré-registrar margens de relevância, amostragem, rubrica, tamanho amostral e análise de bootstrap por tarefa (com seeds aninhadas), intervalos de confiança e correções de multiplicidade. Mantemos os modelos de controle fortes; controlar tokens efetivos, usar múltiplos modelos e sementes sem ajustar pelo holdout.

Confundimento atual: o grafo fornece termos intermediários e leituras estruturadas distintas; vantagem agregada não isola o efeito da estrutura. Acrescentar a ablação de dossiê idêntico (mesmos artigos e afirmações, texto linear vs grafo), controles de direção/ordem, cobertura, seleção de candidatos e quantidade de tokens. Nenhuma hipótese descritiva sobre novidade global deriva da ausência de uma ligação na nossa amostra.

## 6. Execução local e avaliação

Na raiz do repositório, Node.js 24+ (TypeScript stripping nativo para scripts/testes):

```sh
npm ci
npm run dev
node --test tests/investigation.test.mjs
```

Abra **Agentes**; selecione par/corte e o painel **Investigação experimental · P0**. As condições textuais funcionam sem caminhos; as gráficas requerem um caminho. Selecione um provedor já configurado. Exportar log JSON para auditoria. O painel ao vivo consulta PubMed contemporâneo, filtrando ano de publicação, não o estado histórico da indexação. Capturas de 2026 podem conter MeSH/atualizações retrospectivas; treinamento do LLM moderno também pode conter a descoberta posterior.

Para benchmark local, prepare um arquivo de especificações **pré-registradas** (IDs de descritores reais no grafo no corte, e pool temático ou PMIDs independentes da política). Exemplo de formato, não um caso validado:

```json
[
  {"id":"case-001","cutoff":2014,"a":"ID_MESH_A","c":"ID_MESH_C","poolSize":250}
]
```

Opcional: `topics` (IDs MeSH de uma área escolhida antes da comparação) ou `pmids` (lista predefinida de até 600 PMIDs). Para o piloto, o congelador escolhe um pool dos postings dos endpoints/tópicos via hash determinístico, sem escolher pelo futuro ou pelos caminhos, recupera e filtra resumos via PubMed e grava revisões SHA-256. Pools pequenos podem omitir braços intermediários: registrar essa cobertura, ampliar temática antes de testar e usar o mesmo pool nos quatro modos. Para publicação, preferir snapshot autoritativo com ano de indexação/conteúdo histórico e IDs curados externamente.

```sh
mkdir -p research/investigation/local-results
node research/investigation/freeze-cases.mjs cases.json research/investigation/local-results/frozen.json
# Ollama deve estar em execução localmente, com um modelo instalado (escolha o tag/digest,
# e teste o tamanho de contexto e a geração JSON no seu hardware).
node research/investigation/benchmark.mjs research/investigation/local-results/frozen.json MODELO_INSTALADO research/investigation/local-results/run-2027 2027
```

O benchmark usa apenas Ollama em loopback, não requer chave paga. O modelo pode precisar de memória maior para os dossiês; ajustar limite de contexto e orçamento antes de pré-registrar, de modo igual entre condições. Cada execução grava `runs.json`, `review-blinded.json` (sem método, mecanismo ou veredito do LLM) e `review-key-private.json` (não fornecer ao avaliador). Conteúdo pode indiretamente revelar o método; isso não é blindagem perfeita.

Entregue itens em ordem aleatória/hash a pelo menos dois pesquisadores; preencha `reviewer`, `novelty`, `grounding`, `testability`, `interestingness` (1–5), `duplicate` (boolean). Novidade exige busca adicional de anterioridade por especialista com sinônimos/mecanismos e data de corte; não pontuar só pela surpresa. Fundamente pelo trecho e desenho, testabilidade pelo desfecho e comparador. Combine os arrays das avaliações sem consultar a chave. Depois:

```sh
node research/investigation/score.mjs runs.json review-key-private.json combined-ratings.json
```

## 7. Critérios de avanço e próximos passos

1. Rodar 20 tarefas piloto predefinidas cobrindo mecanismos divergentes e controles negativos. Medir falhas, orçamento e concordância; corrigir extração antes de comparar qualidade.
2. Verificar entidades via PubTator/curadoria; separar dados e interpretações por estudo (não por PMID apenas), incorporar texto completo quando permitido; treinar/classificar apoio e negação e medir precisão da extração.
3. Acrescentar novidade semântica e busca de anterioridade independente; clusterizar mecanismos por relações e contexto, não apenas nome/title. Medir diversidade e cobertura de mecanismos úteis.
4. Executar fatorial + dossiê idêntico, sementes e modelos fixos; comparar adicionalmente reprodução fiel de HypoKG/THGAgents quando viável. Obter avaliação humana cega, intervalos e análise estatística por tarefa.
5. Selecionar estudo com dados públicos e pré-registrar teste computacional falsificável, incluindo controle de erro estatístico sob pressupostos justificáveis. Avaliar se a investigação teria antecipado um resultado conhecido e se sugere um novo teste realmente útil a um pesquisador.
6. Só então calibrar incertezas, testar aquisição por informação mútua e expandir a generalização para escolha livre de conceitos. Submissão deve registrar resultados reais, inclusive negativos.

## 8. Limitações deliberadas

O protótipo não valida verdade causal, não mede novidade real automaticamente, não prova independência de estudos, não cria novos experimentos físicos, não implementa POPPER/PiEvo integralmente e não constitui grafo causal de todo o PubMed. Falsificação aqui significa crítica documental e especificação de teste, não execução. As relações são vinculadas a trechos literais, mas sua interpretação pode estar incorreta. PMIDs de referências explícitas fora das observações são rejeitados. A ausência de suporte não permite dizer que uma hipótese é falsa. O benchmark em corpus congelado é um piloto de recuperação lexical; a versão completa deve controlar a igualdade de tokens e contrastar uma recuperação semântica forte.

Os testes automatizados com documentos/modelos simulados são verificações de funcionamento, não resultados de pesquisa nem evidências de superioridade.
