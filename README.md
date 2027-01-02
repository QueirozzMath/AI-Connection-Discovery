# AI Connection Discovery

**Exploração de literatura biomédica, análise de redes de conhecimento e geração de hipóteses científicas fundamentadas em evidências.**

O AI Connection Discovery organiza artigos do PubMed e descritores MeSH em redes de coocorrência para investigar relações entre conceitos que ainda não aparecem conectados no recorte analisado. A plataforma combina exploração visual, inferência de ligações e agentes de IA para transformar conexões candidatas em propostas de pesquisa que possam ser examinadas e testadas.

O projeto se inspira na descoberta baseada em literatura desconexa e no modelo A–B–C de Swanson: duas linhas de pesquisa podem compartilhar um conceito intermediário sem que a relação entre seus extremos tenha sido investigada diretamente. Essa estrutura orienta a busca; não demonstra, por si só, uma relação causal.

[**Acessar a plataforma**](https://ia-connection-discovery-agentes.telus-digita-3218.chatgpt.site) · [Política de evidências](pipeline/EVIDENCE_POLICY.md) · [Provedores de IA](AI_PROVIDERS.md)

> Plataforma experimental de apoio à pesquisa. As hipóteses geradas exigem revisão das fontes e validação independente; não constituem recomendações clínicas nem descobertas comprovadas. O acesso ao Site depende das permissões configuradas pelo proprietário.

## Do grafo ao parecer

Na aba **Agentes**, escolha o corte e o objetivo da pesquisa. O filtro oferece investigação de doença, mecanismo, aplicação de técnica, transferência entre áreas, reposicionamento e exploração aberta. Um descritor de doença junto a uma substância mapeada a um uso terapêutico no MeSH permite investigar reposicionamento. Uma indicação aprovada prévia e a plausibilidade para outra doença precisam ser conferidas nas fontes. A classificação usa a edição 2026 do vocabulário, inclusive ao explorar cortes históricos.

O seletor de pontes exige suporte em ambos os braços e descarta intermediários acima do percentil 90 de grau do grafo do corte. A lista pré-calculada reserva candidatos para os objetivos disponíveis e limita a seis os pares que repetem a mesma ponte principal. Para os artigos recuperados, o agente consulta até seis textos integrais no PubMed Central por execução. O servidor extrai trechos para a análise em memória e verifica as citações contra o material fornecido. O relatório identifica os PMIDs analisados apenas pelo resumo e o motivo. A opção **Exportar PDF** baixa um documento A4 paginado, com fonte incorporada, referências clicáveis, plano NeuriCo e veredito posterior, quando disponível.

A visão geral inclui os 31.110 descritores MeSH 2026. Cada década exibe todos os descritores indexados naquela janela. A rede 2D usa uma projeção DrL compartilhada entre os períodos, com pesos derivados das coocorrências e da hierarquia MeSH. A vista 3D usa as mesmas coordenadas em camadas. Gere as posições com `python scripts/atlas-layout.py public/data` em um ambiente com `igraph` e `numpy`.

O mapa carrega frequências e uma seleção de arestas para cada período. Ao selecionar um descritor, a plataforma baixa um bloco comprimido com a vizinhança completa e disponibiliza todas as conexões em uma lista paginada. Em **Agentes → Atlas PubMed · décadas**, a seleção de pontes cruza as vizinhanças completas de A e C e consulta artigos e textos do PMC dentro das datas do período. [Método visual do ETO Map of Science](https://eto.tech/tool-docs/mos/index.html#map-coordinates-1)

**Artigos → PubMed completo** consulta o índice remoto do NCBI por termo e período. Os visitantes podem pesquisar fora da amostra de 105.051 artigos usada no mapa. O espelho Parquet opcional armazena os metadados de cada lote com ZSTD. As consultas ao índice remoto funcionam independentemente desse espelho.

### Pesquisa e resultados

[Estudo de recência das pontes](research/pubmed2026/README.md) · [Manuscrito em inglês](research/pubmed2026/manuscript/main.pdf) · [Fontes LaTeX](research/pubmed2026/manuscript/main.tex) · [Experimentos](research/pubmed2026/REPRODUZIR.md)

O estudo processou a distribuição do PubMed de 2026 e reteve 33.862.858 artigos. Em sete cortes, uma correção que compara cada caminho com a atividade esperada de seus descritores elevou a MAP de 0,12779 para 0,13016. A vantagem variou com o horizonte. A validação por citações não estabeleceu influência científica maior. O mapa interativo mantém sua amostra própria e os escores experimentais não alteram o ranking em produção.

O [benchmark anterior](research/EVALUATION.md) e os [manuscritos históricos](research/icml2027/) documentam a versão amostral. Seus números não fundamentam as conclusões do estudo com o PubMed completo.

## O que a plataforma oferece

| Recurso                    | Aplicação                                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Mapa interativo**        | Exploração de descritores e conexões em rede 2D, hierarquia MeSH e visualização 3D.                                         |
| **Filtros e busca**        | Seleção por período, categorias, termos-chave e identificadores MeSH, com operadores AND/OR.                                |
| **Exploração de artigos**  | Lista paginada, navegação pela árvore MeSH, rede artigo–descritor e links para as fontes no PubMed.                         |
| **Inferência de conexões** | Priorização de pares com conceitos intermediários e suporte bibliográfico disponível.                                       |
| **Agentes científicos**    | Formulação de hipóteses, fundamentação, avaliação crítica, validação experimental proposta e possíveis aplicações.          |
| **Verificação posterior**  | Busca separada na literatura publicada após o corte para examinar uma hipótese e suas previsões.                            |
| **Avaliação temporal**     | Consulta a métricas exportadas pelo pipeline, incluindo AUC, conexões observadas posteriormente e tempo até sua observação. |
| **Experiência de uso**     | Interface em português e inglês, temas claro/escuro, guia interativo e painéis redimensionáveis.                            |

Os resultados da aba Agentes permanecem disponíveis ao navegar entre abas, até que o usuário gere um novo resultado ou selecione outra conexão. As chaves de API ficam somente na memória da sessão e são removidas ao recarregar a página.

## Como funciona

1. **Selecionar o recorte.** O ano de corte delimita os dados usados para explorar a rede e recuperar evidências históricas.
2. **Identificar uma conexão candidata.** O sistema busca caminhos A–B–C e prioriza a especificidade das pontes, o suporte nos braços e características da rede.
3. **Conferir as evidências.** O servidor recupera os artigos, verifica datas, descritores e disponibilidade de resumos antes de permitir a geração.
4. **Formular e criticar a hipótese.** O agente recebe o dossiê bibliográfico e distingue observações documentadas, extrapolações, mecanismos propostos e explicações alternativas.
5. **Propor um teste.** O relatório apresenta uma previsão testável, um desenho experimental proposto e condições que poderiam refutar a hipótese.
6. **Examinar a literatura posterior.** Em uma etapa independente, o usuário pode buscar estudos posteriores ao corte para avaliar a proposta.

O modo ampliado permite explorar caminhos com três ou quatro ligações. Esses caminhos recebem uma penalização na priorização e são identificados como mais especulativos: a existência das ligações intermediárias não implica a relação entre os extremos.

### Critérios científicos e rastreabilidade

- O critério bibliográfico inicial exige, experimentalmente, **dois PMIDs distintos com resumo utilizável por ligação**, além de diversidade mínima de artigos no caminho.
- As evidências são verificadas novamente no servidor no momento da geração.
- As referências produzidas pelo agente precisam pertencer ao conjunto de artigos recuperados; uma proposta deve citar suporte para cada ligação do caminho.
- Respostas incompletas, fora do formato esperado ou com referências não fornecidas são rejeitadas.
- O relatório identifica o modelo utilizado e preserva o ano de corte e a avaliação das evidências.
- Falhas de recuperação são diferenciadas de ausência de evidências.
- Consultas exatas, data da recuperação e tipos de publicação acompanham as referências e o PDF. Registros identificados como retratados e resumos insuficientes não contam para o piso bibliográfico.
- O veredito exige referências compatíveis com sua conclusão; a tradução preserva números, sinais e percentuais.

O limiar de dois artigos é uma regra operacional experimental. Ele não comprova independência entre estudos, qualidade metodológica, replicação nem compatibilidade entre espécies, tecidos, doses ou intervenções. Esses aspectos precisam ser examinados na avaliação científica.

Consulte a [política de evidências](pipeline/EVIDENCE_POLICY.md) para os critérios completos e os limites da exploração.

## Dados e cobertura

O projeto utiliza artigos do **PubMed/MEDLINE** e o vocabulário **Medical Subject Headings (MeSH)** da National Library of Medicine.

Os metadados dos artefatos publicados nesta versão informam:

| Componente                        | Cobertura       |
| --------------------------------- | --------------- |
| Artigos no corpus                 | **105.051**     |
| Período do corpus                 | **1985–2025**   |
| Vocabulário MeSH                  | Edição **2026** |
| Descritores no vocabulário        | **31.110**      |
| Termos registrados no vocabulário | **267.012**     |

A base é uma **amostra estratificada por ano e ramo MeSH**, não uma cópia integral do PubMed. O número de nós, arestas e artigos exibidos varia com o corte, os filtros e os limites de exportação. A presença de um descritor no vocabulário não significa que ele apareça no grafo de todos os períodos.

O corpus publicado disponibiliza PMIDs, títulos, anos e descritores. Autores, periódico e DOI não fazem parte de todos os recortes. Resumos e informações adicionais para os agentes são recuperados pelo serviço de literatura quando disponíveis.

As contagens podem ser conferidas em [index.json](public/data/index.json) e [corpus-stats.json](public/data/corpus-stats.json).

## Modelos de IA

Em **Agentes**, espere a confirmação das evidências e clique em **Gerar hipótese**. O modo **Gratuito → Automático** pede diretamente o relatório. Quando as tentativas gratuitas se esgotam, apresenta uma hipótese bibliométrica identificada como sem IA. Para obter essa previsão imediatamente, selecione **Bibliométrica**. Ela estima uma relação de indexação a testar com novos artigos e não estabelece mecanismo biológico. A recuperação de evidências ainda depende do PubMed.

Para obter um parecer de IA sem pagar por chamada, também é possível executar o servidor da aplicação com Ollama local. Consulte o [guia de configuração e diagnóstico](AI_PROVIDERS.md). A opção de rascunho pede uma chamada adicional de IA. A verificação posterior e a investigação experimental dependem de IA e têm cotas próprias.

| Modo                         | Configuração                                             | Observações                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gratuito**                 | Não exige chave pessoal.                                 | Usa o acesso anônimo da OVHcloud; uma credencial da plataforma pode habilitar o roteador gratuito do OpenRouter. Sujeito a cotas e disponibilidade. |
| **Chave pessoal**            | Provedor, identificador do modelo e chave de API.        | Suporta Google Gemini, OpenAI, Anthropic/Claude e OpenRouter. O provedor pode cobrar pelo uso.                                                      |
| **Modelo próprio / LiteLLM** | Endereço base HTTPS autorizado, modelo e chave opcional. | Conecta a um gateway existente compatível com Chat Completions e saída JSON.                                                                        |

O modo gratuito **não migra automaticamente para modelos pagos**. Chaves pessoais são enviadas somente ao provedor escolhido e não entram no conjunto de alternativas gratuitas. As mesmas validações de evidência e referências se aplicam a todos os modos.

Um modelo instalado apenas no computador do usuário ou em uma rede interna precisa de um gateway acessível pelo servidor hospedado. Endereços próprios devem ser autorizados pelo administrador; a aplicação não aceita destinos arbitrários nem acompanha redirecionamentos de requisições com credenciais.

Consulte [AI_PROVIDERS.md](AI_PROVIDERS.md) para os contratos de integração, prazos, tratamento de erros e configuração do LiteLLM.

## Arquitetura

- **Interface:** React, TypeScript, TanStack Router/Start, TanStack Query, Tailwind CSS e componentes Radix UI.
- **Visualização:** renderização Canvas para os mapas e componentes de gráficos para distribuições e métricas.
- **Servidor web:** server functions para recuperação bibliográfica, validação de evidências e comunicação com as APIs de IA.
- **Pipeline de dados:** scripts Python para ingestão, construção dos grafos, exportação de recortes e avaliação temporal.
- **Serviço de dados opcional:** API Python com SQLite e agregações anuais, hospedada separadamente quando utilizada em produção.
- **Hospedagem do Site:** Cloudflare Workers, com identidade de projeto e configuração em `.openai/hosting.json`.

```text
src/components/     Componentes de interface, mapas e relatórios
src/routes/         Páginas e fluxos da aplicação
src/lib/            Inferência, evidências, APIs, provedores e estado de sessão
public/data/        Corpus, vocabulário e recortes publicados
pipeline/           Ingestão, processamento, serviço de dados e avaliação
tests/              Testes de dados, interação, evidências e provedores
```

## Executar localmente

### Pré-requisitos

- Node.js **22.18 ou superior**, com npm.
- Git.
- Python **3.11 ou superior** para executar o serviço de dados e os pipelines opcionais.

### Aplicação web

```bash
git clone https://github.com/QueirozzMath/AI-Connection-Discovery.git
cd AI-Connection-Discovery
npm ci
npm run dev
```

Abra o endereço informado pelo Vite no terminal. Execute os comandos a partir da pasta do projeto.

No Windows PowerShell, se a política de execução bloquear `npm.ps1`, utilize `npm.cmd ci` e `npm.cmd run dev`.

### Variáveis de ambiente

Crie um arquivo `.env.local` apenas quando precisar configurar os recursos opcionais. Não publique esse arquivo.

| Variável              | Finalidade                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `AI_DISABLE_KILO`    | Defina `1` para desativar o roteador anônimo Kilo AI. Padrão: habilitado. |
| `AI_OLLAMA_MODEL` | Modelo Ollama instalado junto ao servidor, por exemplo `qwen3:8b`. |
| `OPENROUTER_API_KEY`  | Credencial da plataforma para habilitar o roteador de modelos gratuitos.                 |
| `AI_CUSTOM_ENDPOINTS` | Lista de endereços base HTTPS autorizados para modelos próprios, separados por vírgulas. |
| `MAP_API_URL`         | Endereço do serviço Python de dados, quando hospedado separadamente.                     |
| `MAP_API_TOKEN`       | Token compartilhado com esse serviço, quando configurado.                                |
| `NCBI_API_KEY`        | Credencial opcional para scripts de ingestão que a utilizam.                             |

O modo gratuito tenta Kilo AI (somente modelos gratuitos e sem chave), OVHcloud e OpenRouter (quando configurado). Respeita cotas compartilhadas de Kilo/OpenRouter e as cotas de cada modelo da OVHcloud, sem mudar para modelos pagos. As respostas passam pelas mesmas validações científicas independentemente do provedor. Os serviços externos recebem as evidências selecionadas: não envie dados confidenciais. As chaves pessoais de IA são informadas na própria interface. Não coloque segredos em variáveis `VITE_*`, arquivos versionados ou no manifesto de hospedagem. Na hospedagem, configure as variáveis no ambiente do servidor.

### Serviço de dados opcional

O importador e a API local de referência podem ser executados em um segundo terminal:

```bash
python pipeline/map_store.py --input pipeline/cache/pubmed_corpus.jsonl.gz
python pipeline/map_api.py --host 127.0.0.1 --port 8090
```

A aplicação possui artefatos publicados para exploração sem esse serviço. As consultas disponíveis e o caminho de recuperação dependem do recurso utilizado. Em desenvolvimento, a integração procura o serviço em `http://127.0.0.1:8090`.

A API Python de referência não substitui uma configuração de servidor adequada para produção. Veja [a documentação do mapa e da ingestão](pipeline/MAP_ARCHITECTURE.md); contagens históricas desse documento podem se referir a recortes anteriores.

### Verificações e build

```bash
node --test tests/*.test.mjs
npx tsc --noEmit
npm run build
```

O projeto também disponibiliza `npm run lint` e `npm run format`. Os pipelines de treinamento podem exigir dependências adicionais, como NumPy e scikit-learn; consulte os imports e as instruções do script escolhido antes de executar uma reconstrução dos dados.

## Limitações e interpretação dos resultados

- **Coocorrência não é causalidade.** Uma ligação indica associação de descritores em artigos, não uma relação experimental demonstrada entre eles.
- **Ausência no grafo não prova ineditismo.** Uma relação pode estar descrita fora da amostra ou não ser capturada pela indexação utilizada.
- **Métricas de ligação não validam hipóteses científicas.** AUC, confirmação posterior de uma aresta e lead time avaliam aspectos da rede; não demonstram que o mecanismo proposto esteja correto.
- **O corte temporal controla as evidências fornecidas, não o conhecimento prévio do LLM.** Modelos podem ter sido treinados com literatura posterior; avaliações históricas precisam considerar essa fonte de viés.
- **A cobertura é parcial.** Indexação MeSH, acesso a resumos, amostragem e limites de exportação afetam os resultados.
- **Serviços externos têm cotas e políticas próprias.** Latência, indisponibilidade e condições de tratamento dos dados variam entre NCBI e provedores de IA.

O objetivo da plataforma é tornar a exploração e a formulação de hipóteses mais rastreáveis, oferecendo evidências e critérios explícitos para a revisão do pesquisador.

## Contribuir

Contribuições podem incluir correções, melhorias de visualização, ampliação documentada da base, novos adaptadores de IA e avaliações reproduzíveis. Descreva o problema, a mudança proposta e como ela foi verificada ao abrir uma issue ou pull request.

Mudanças na inferência ou nos agentes devem preservar a separação temporal, a rastreabilidade dos PMIDs, a distinção entre evidência e especulação e o isolamento das credenciais.

## Armazenamento analítico opcional

Para analisar lotes XML oficiais já baixados, execute os comandos abaixo em um ambiente Python isolado. Cada diretório de saída corresponde a uma edição anual. A inclusão de um novo lote dispensa a reconstrução dos anteriores. O checksum identifica lotes repetidos. A visão escolhe a última revisão por PMID e aplica exclusões.

```sh
python -m pip install duckdb==2.0.1
python pipeline/pubmed_parquet.py --output pipeline/data/2026 arquivos/pubmed26n*.xml.gz
```

Abra DuckDB no diretório de saída e carregue [pubmed_current.sql](pipeline/pubmed_current.sql). Os lotes contêm metadados de artigos e descritores. Registros de livros e textos integrais ficam fora da conversão. Uma cobertura nacional integral requer a baseline completa e todos os incrementos subsequentes, com armazenamento fora do navegador. [Distribuição oficial do PubMed](https://pubmed.ncbi.nlm.nih.gov/download/)

A classificação terapêutica pode ser reconstruída com `python pipeline/mesh_therapeutic_actions.py pa2026.xml`. [Arquivo de ações farmacológicas do MeSH](https://nlmpubs.nlm.nih.gov/projects/mesh/MESH_FILES/xmlmesh/pa2026.xml)

## Pesquisa experimental: investigação adaptativa (P0)

Nesta branch, a aba **Agentes** possui um painel experimental separado para comparar recuperação textual e grafos, em regimes fixo e adaptativo. Ele registra evidências com proveniência, mecanismos concorrentes, consultas de contraevidência e uma crítica em etapa distinta. As hipóteses continuam exploratórias; não foram validadas cientificamente.

Consulte a [arquitetura matemática, referências, comandos de execução e protocolo do benchmark](research/investigation/ARCHITECTURE.md). O benchmark usa corpus congelado e um modelo Ollama local, sem depender de chave paga. O fluxo padrão publicado é preservado; o motor conectado fica disponível nas rotas opcionais.


## Scientific Knowledge Engine 2.0 — infraestrutura escalável (experimental)

O motor opcional em [pipeline/knowledge_engine](pipeline/knowledge_engine/README.md)
processa arquivos XML oficiais, preserva eventos em Parquet/ZSTD e materializa um
catálogo DuckDB com resumos, associações MeSH e agregações anuais de coocorrências e
disponibilidade bibliográfica. A ingestão é retomável, com hashes, atualizações e exclusões
transacionais, limites de memória e guarda de espaço em disco.

O mapa pode usar o serviço local/remoto via `MAP_API_URL`. O painel experimental dos agentes
pode usar o corpus importado via `INVESTIGATION_CORPUS=knowledge-engine`, sem trocar
silenciosamente de corpus em caso de falha. As rotas originais e recortes publicados são
preservados. Consulte o [guia Docker / MacBook Air](pipeline/knowledge_engine/README.md)
para importar lotes, servir a API, exportar o atlas compacto e interpretar as limitações.

A [auditoria operacional de 330 mil registros](research/knowledge-engine/README.md)
documenta os resultados e limites da primeira importação real.

### Phase 2 — recuperação indexada

A [busca textual e semântica local](pipeline/knowledge_engine/README.md#indexed-search-phase-2)
usa um índice FTS5/BM25 somente textual, LSA/TF-IDF com vetores int8 em disco e fusão de rankings.
O índice é versionado por corpus e ano de corte, e a rota opcional **`/articles?source=indexed`** permite
comparar os três modos sem expor a base inteira ao navegador. O painel de investigação pode usar
`INVESTIGATION_RETRIEVAL=lexical|hybrid|scan|auto` com o motor configurado. Docker não é obrigatório.

[Auditoria do corpus de 1,02 milhão e benchmark de recuperação](research/knowledge-engine/million-validation-notes.md).

### Phase 3 — descoberta e investigação no corpus conectado

Na rota opcional **`/hypotheses?source=engine`**, selecione os conceitos MeSH, ano de corte,
descoberta aberta (A → ?) ou fechada (A → C), e caminhos de 2–4 arestas com
suporte bibliográfico. Revalidação no servidor na mesma revisão do corpus.
O agente textual não recebe o caminho; ambos usam mesmo perfil de recuperação,
corte e orçamento. Não há fallback automático para o corpus antigo. Para cortes
anteriores, construa o índice correspondente.
[Piloto e protocolo](research/knowledge-engine/discovery-validation-notes.md) ·
[Roadmap até PubMed completo e ICML 2027](research/ROADMAP.md).

### Phase 4 — escala contígua até o PubMed completo

A expansão usa um novo volume desde o lote 1, sem alterar a amostra recente
anterior. O controlador mede registros efetivamente importados, retoma da
última transação verificada e para nos limites de tempo/disco; o script só
constrói o índice após atingir a meta e audita a revisão selada.

```bash
bash tools/knowledge-engine/grow-milestone.sh "$HOME/AI-Connection-Discovery-data/full-2026" 5000000 2026
```

Substitua o diretório pelo volume local/SSD de sua escolha. Consulte o
[guia operacional de escala](pipeline/knowledge_engine/README.md#phase-4--contiguous-annual-baseline-scaling-5m--10m--complete)
antes da importação e a [roadmap científica](research/ROADMAP.md). O corpus e
índices não são incluídos no Git.

A validação do atlas mantém a rota padrão `/progress`; a auditoria do motor local está disponível em `/progress?view=engine`.
