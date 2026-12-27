# Validação independente da extração de MEDLINE

## Comparação por evento

Baixei novamente os lotes 0001 e 1000 da [baseline](https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/) e 1335 e 1779 de [atualizações](https://ftp.ncbi.nlm.nih.gov/pubmed/updatefiles/) da edição PubMed 2026 em um diretório separado. Os quatro arquivos passaram pela conferência de MD5 publicado pela NLM. Recompilei os dois programas C++ em um diretório temporário. O leitor de referência usa gzip e xml.etree.ElementTree da biblioteca padrão Python. Para cada evento, comparei PMID, ano de publicação, ano do evento MEDLINE, ano de conclusão, indicadores de revisão bibliográfica e retratação, lista ordenada de descritores e tipo de operação. Também comparei a ordem dos eventos.

| Lote | Eventos | Revisões bibliográficas | Retratações | Exclusões | Divergências |
|---|---:|---:|---:|---:|---:|
| 0001 | 30.000 | 1.392 | 1 | 0 | 0 |
| 1000 | 30.000 | 2.731 | 53 | 0 | 0 |
| 1335 | 14.297 | 1.568 | 44 | 19 | 0 |
| 1779 | 5.196 | 700 | 1 | 7 | 0 |
| Total | 79.493 | 6.391 | 99 | 26 | 0 |

A comparação do extrator usa binários produzidos de novo a partir do código-fonte. Somente o arquivo de produção 0001 estava pronto quando sua comparação foi executada. O campo archived_matches nulo no JSON significa que o lote de produção ainda não estava disponível. O programa comparar_arquivos.py confere esses arquivos posteriormente por SHA-256.

## Comparação após resolução

Reuni **apenas os quatro lotes** em ordem cronológica numa pasta vazia, com numeração sequencial local para o programa resolve.cpp. Reimplementei em Python o controle de estado por PMID e os filtros de elegibilidade. A referência usa o mesmo vocab.tsv. A verificação cobre a aplicação do vocabulário, sem verificar independentemente as datas de introdução na fonte da NLM.

Dos 79.467 artigos ativos, 61.597 tinham descritores. O programa excluiu 71 por retratação e 341 por datas, depois descartou 61.613 ocorrências de descritores cuja introdução ultrapassava o ano atribuído. Nove artigos adicionais ficaram sem descritor. A referência e o C++ produziram exatamente **61.176 PMIDs e 609.898 associações artigo–descritor**. Comparei as tuplas completas com PMID, ano do arquivo, publicação, flags e vetor de índices ordenados. Os 26 pedidos de exclusão não encontraram seus PMIDs nos quatro lotes. Não houve substituições nessa combinação. Não havia livros. Os totais desta verificação não estimam a cobertura da base nacional.

## Verificação com substituições reais

Para exercitar substituições de versões do mesmo PMID, executei uma segunda comparação com os lotes consecutivos 1335, 1336 e 1337, novamente em pasta vazia e com MD5 válido. Dos 46.375 eventos, ocorreram **5.107 substituições** e 29 pedidos de remoção sem PMID ativo no conjunto. Restaram 41.239 documentos ativos. Os dois métodos concordaram nos 16.865 PMIDs retidos e nas 180.217 associações com descritores. Os 24.396 eventos do lote 1336 e os 7.682 do 1337 também coincidiram integralmente na extração e na ordem.

Como o lote 1335 entra nas duas verificações, a cobertura combinada soma **111.571 eventos em seis arquivos distintos**, sem divergência nos campos lidos. As resoluções são testes separados, sem soma de resultados por PMID.

## Limitações e teste de fronteira

O teste sintético isolado confirmou que o programa substitui um PMID, remove outro e aceita o intervalo “2001 Dec-2002 Jan”. Detectou uma perda se o campo MedlineDate começar por texto, como “Spring 2001”. A função year usa atoi no início do conteúdo, produz zero e o resolvedor rejeita o documento. A referência extrai 2001. Nos quatro lotes reais, nenhuma divergência desse tipo foi observada. Uma correção é localizar o primeiro ano de quatro dígitos limitado ao campo MedlineDate e contabilizar campos sem ano válido. O extrator por texto também depende da formatação literal das tags e agrupa os artigos, livros e exclusões. Não é um leitor XML geral.

O ano operacional é o máximo entre publicação, evento MEDLINE e conclusão. O código exige ao menos um dos dois marcadores de processamento e exclui descritores introduzidos depois do ano. Esses critérios não reconstituem reindexações, retratações e exclusões posteriores. O status atual é aplicado retrospectivamente. O código usa o ano inicial de períodos que atravessam dezembro, e o tipo Review é marcado, mas continua elegível. Para evitar que anos residuais de uma execução anterior contaminem o grafo, executar a resolução em um diretório years vazio.

## Reprodução

Na pasta que contém full e auditoria, use Linux com Python 3.12, curl, g++ com C++17 e libdeflate.so.0. A primeira e a segunda chamada fazem downloads novos. Todas as compilações e execuções C++ ocorrem em diretórios temporários. Os registros JSON contêm os hashes das fontes, do vocabulário e dos produtos binários, além dos MD5 dos XML.

```bash
python auditoria/verifica_xml.py
python auditoria/verifica_xml.py --files 1335 1336 1337 --output auditoria/atualizacoes.json
python auditoria/limites_xml.py
python auditoria/comparar_arquivos.py
```

O último comando pressupõe que a ingestão principal já terminou nos lotes auditados. PENDING sinaliza arquivos ausentes e MISMATCH indica conteúdo divergente. A pasta full não é modificada.
