# O que uma ponte específica deve decidir?

**Recomendação editorial.** Apresentar um estudo de avaliação de políticas de busca. A decisão central é se o caminho usado para explicar um candidato também deve determinar sua posição. Título possível em inglês — *Should Evidence Paths Also Rank Candidates? A Temporal Evaluation of Biomedical Literature Discovery*. O resultado atual sustenta uma conclusão sobre coindexação. A utilidade para cientistas é uma segunda pergunta ainda aberta.

## Comparação dirigida com trabalhos anteriores

Esta é uma revisão seletiva de fontes primárias e documentação, sem pretensão de cobertura sistemática. As propostas de reutilização indicam desenhos ou componentes a testar. Nenhum código externo foi incorporado nesta revisão.

| Referência | O que aproveitar | Comparação que importa |
|---|---|---|
| [Swanson, 1986](https://doi.org/10.1353/pbm.1986.0087) | Separar descoberta aberta de busca por intermediário entre extremos conhecidos | Congelar o universo de candidatos antes de ler o futuro. Relatar casos sem ponte e falsos negativos da amostra. |
| [SciAgents](https://github.com/lamm-mit/SciAgentsDiscovery) | Caminhos ontológicos, proposta e crítica em materiais | Grafos e agentes já aparecem juntos. Comparar o mesmo dossiê com caminho visível ou oculto para isolar o efeito da representação. |
| [VirSci](https://arxiv.org/abs/2410.09403) e [Co-Scientist](https://arxiv.org/abs/2502.18864) | Diversificação de propostas, crítica e seleção iterativa | Comparar com um único agente iterativo sob o mesmo teto de tokens. O fatorial atual não isola a quantidade de agentes. |
| [Kosmos](https://arxiv.org/abs/2511.02824) | Estado compartilhado e rastreabilidade de análises | Reutilizar os recibos locais e medir afirmações apoiadas por trechos, incluindo as que o crítico rejeitou. |
| [The AI Scientist](https://arxiv.org/abs/2408.06292) | Automação de experimentos e registro de resultados | Manter a avaliação humana independente de quem gerou a proposta. |
| [PrimeKG](https://github.com/mims-harvard/PrimeKG) e [OptimusKG](https://github.com/mims-harvard/OptimusKG) | Relações tipadas para auditoria externa e mapeamento de entidades | Conferir licença, versão e data de cada fonte. Um grafo recente pode revelar o futuro e contaminar o teste histórico. |

## Evidência produzida

A partir da raiz, executar `python pipeline/bridge_audit.py` com o ambiente do benchmark temporal. O [JSON](results/bridge_audit.json) registra hashes, contagens e métricas. Cada amostra contém 80 mil pares antes da seleção. Quatro cortes, horizonte de quatro anos, sementes 17, 31 e 53. O filtro mantém pares com pontuação específica positiva. Entre esses mesmos pares, RA usa todos os vizinhos comuns e a variante específica só soma pontes que passam os critérios de suporte, grau e vocabulário. Atribuímos crédito esperado aos empates na fronteira do orçamento.

| Média simples dos 12 resultados | RA | Específica |
|---|---:|---:|
| AP | 0,06247 | 0,05039 |
| P@50 | 9,33% | 8,50% |
| P@100 | 8,17% | 8,17% |
| P@500 | 6,57% | 5,82% |

RA venceu em AP nas 12 combinações. O empate agregado em P@100 impede prometer mais acertos para uma equipe que revisa cem pares. As amostras compartilham documentos e descritores. Não interpretar 12 comparações como ensaios independentes. A análise é exploratória após conhecer os resultados da primeira semente. Validar em outra coleção com protocolo congelado, reamostragem por descritor e controle de grau, produtividade e área. O vocabulário MeSH moderno e revisões dos registros limitam a fidelidade histórica.

## Auditoria e próximos experimentos

1. A revisão 4031abf inclui [auditoria de 167 lotes](knowledge-engine/five-million-reproduction-gate-2026-12-18.json) com 5.010.000 registros e 2.434.253 elegíveis entre 1962 e 1993. Os dados brutos e índices ficaram fora do Git. A janela 2006–2022 do estudo usa a amostra menor. Para replicação em escala usar cortes compatíveis com cobertura anual auditada ou expandir até cobrir todo o acompanhamento. O plano de 10 milhões estima 39,82 GB livres para expansão. Recuperar a raiz persistente correspondente antes do lote 168.
2. Congelar perguntas por domínio, dificuldade e grau antes da geração. Separar piloto e confirmação. Dimensionar a amostra com variância entre perguntas e diferença mínima útil decidida com revisores. Testar texto/grafo × estático/adaptativo com seis consultas e cinco etapas. Arquivar versão do modelo, custos, falhas, abstenções e tokens. Temperatura zero pode produzir respostas idênticas entre sementes. Sondar memorização com nomes mascarados e controle sem literatura.
3. O executor `research/investigation/engine-benchmark.mjs` aceita semente inteira opcional após o modelo. Usar saídas separadas por semente e o mesmo arquivo congelado. Distribuir apenas os itens cegos, guardar a chave em separado e colher duas avaliações independentes por item. Verificar se o texto denuncia o método. Reportar concordância ordinal e proporção de duplicatas. Aprovar o protocolo institucional aplicável antes de recrutar.
4. Concatenar os arrays privados de execuções, chaves e notas separadamente. Executar `node research/investigation/score.mjs runs.json key.json ratings.json`. O desfecho é propostas úteis por consulta com novidade, fundamentação e testabilidade médias ≥4/5 e nenhuma marca de duplicata. O contraste principal proposto é a interação (grafo adaptativo menos estático) menos (texto adaptativo menos estático). Em caseWeighted cada pergunta recebe peso igual após média das sementes completas. Os intervalos percentis de 5.000 reamostragens condicionam nos avaliadores. Publicar exclusões por modo e análise de sensibilidade a falhas. Não inferir validação de mecanismos por coindexação.
5. Para uma submissão centrada na avaliação, considerar *Datasets, Evaluations and Benchmarks* da [chamada oficial](https://icml.cc/Conferences/2027/CallForPapers). Conferir anonimização, pacote reproduzível sem URLs identificadoras, declaração de IA, impacto e deveres de revisão. O ZIP do Overleaf serve para edição. Submeter um PDF único com até oito páginas principais. Criar conta OpenReview até 31/12/2026 conforme recomendação. Resumo até 14/01 e artigo até 22/01/2027 às 23h59 AoE. Conferir pagamento de US$20 ou benefício aplicável até 28/01 AoE.
