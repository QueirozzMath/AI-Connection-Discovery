# Fontes para uma replicação histórica independente da edição de 2026

O [BioASQ, tarefa A](https://participants-area.bioasq.org/datasets/), cataloga conjuntos anuais de treino de 2013 a 2022 com PMID, ano de publicação e termos MeSH. A série permite estudar mudanças nas associações artigo–descritor entre versões. Os artigos provêm do PubMed e muitos reaparecem em anos sucessivos. A independência aqui diz respeito à edição arquivada, sem garantir independência estatística nem cobertura integral do PubMed.

## Testes de disponibilidade

| Fonte | Observação direta | Uso possível |
|---|---|---|
| [Diretório do NCBI](https://ftp.ncbi.nlm.nih.gov/pubmed/) e [baseline](https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/) | HTTP 200, edição 2026. Os caminhos testados `oldbaseline/`, `baseline-2020/` e `baseline/pubmed21n0001.xml.gz` retornaram 404. | Não localizei nessas rotas uma série pública de edições XML anteriores. |
| [Arquivo anual da NLM](https://nlmpubs.nlm.nih.gov/projects/mesh/) | Diretórios de 2011 a 2026 e [arquivo agrupado anterior](https://nlmpubs.nlm.nih.gov/projects/mesh/1999-2010/xmlmesh/). O XML de 2021 respondeu HTTP 206 com 1.024 bytes iniciais, primeiro descritor D000001, Calcimycin. | Reconstituir o vocabulário e as árvores disponíveis em cada ano. O XML de descritores não contém as atribuições aos PMIDs. |
| [BioASQ 2017](https://participants-area.bioasq.org/Tasks/5a/trainingDataset/raw/allMeSH/), [2020](https://participants-area.bioasq.org/Tasks/8a/trainingDataset/raw/allMeSH/), [2021](https://participants-area.bioasq.org/Tasks/9a/trainingDataset/raw/allMeSH/) e [2022](https://participants-area.bioasq.org/Tasks/10a/trainingDataset/raw/allMeSH/) | As quatro consultas terminaram na página de login. O catálogo oficial informa respectivamente 12.834.585, 14.913.939, 15.559.157 e 16.218.838 artigos. | Requer acesso autenticado. Os conjuntos com seleção de periódicos, como 2016b, têm outra cobertura. |
| [Cópia pública BioASQ 2022](https://huggingface.co/datasets/jmhb/pubmed_bioasq_2022/tree/3082ea61ed0f87f25695746c1f1c0365d3d466e8/data) | HTTP 206 para o JSON, total anunciado de 28.884.662.440 bytes. Primeiro registro com PMID 34823483, ano 2021 e lista `meshMajor`. | Uma versão acessível para teste de leitura. A descrição do espelho menciona cerca de 23 milhões de documentos, divergindo do catálogo. Antes de usá-la, conferir a contagem de PMIDs únicos e a procedência com o original. |

A verificação foi parcial. Não foram transferidos os arquivos completos, nem calculadas métricas históricas adicionais. Estes comandos repetem as duas leituras limitadas.

```sh
curl -fsSL --range 0-1023 --max-filesize 1024 \
  https://nlmpubs.nlm.nih.gov/projects/mesh/2021/xmlmesh/desc2021.xml
curl -fsSL --range 0-4095 --max-filesize 4096 \
  https://huggingface.co/datasets/jmhb/pubmed_bioasq_2022/resolve/3082ea61ed0f87f25695746c1f1c0365d3d466e8/data/allMeSH_2022.json \
  | sha256sum
```

O SHA-256 dos 4.096 bytes iniciais foi `ee4639bccff4921fa552904561dec61d209d2f7a0cabf96e33785e5c3f837455`. Esse valor identifica apenas o trecho consultado.

## Protocolo proposto

1. Obter versões consecutivas oficiais com a mesma regra de inclusão. Congelar hashes e datas de disponibilização. Conferir PMIDs únicos e repetidos, ano, periódicos, tamanho das listas e estabilidade da amostra. O nome `meshMajor` sozinho não comprova que os termos sejam exclusivamente tópicos principais. Verificar a definição em cada versão.
2. Resolver nomes para UIs pelo XML do ano correspondente. Conservar uma tabela de nomes ausentes, ambíguos, divididos ou fundidos. Restringir o desfecho primário aos identificadores que já existiam no corte. Sem correspondência segura, excluir da análise primária e quantificar a perda.
3. Construir o grafo apenas com o primeiro arquivo da janela. Fixar critérios de elegibilidade, âncoras, escores e desempates antes de abrir a versão seguinte. A data de publicação não identifica a data de indexação. Usar a primeira edição observada para definir a disponibilidade e informar a censura à esquerda dos artigos da primeira edição.
4. Comparar na versão seguinte a primeira coindexação em PMIDs ausentes no início com a mudança de termos em PMIDs antigos. Separar ainda as inclusões de artigos publicados antes do corte. Uma nova inclusão pode refletir ampliação de cobertura. Medir a sensibilidade em periódicos comuns às duas versões.
5. Repetir as métricas de ranking por âncora e calcular diferenças pareadas com intervalos agrupados por âncora. Divulgar separadamente o resultado do BioASQ e o da edição 2026. Há diferenças de amostragem e faltam no formato divulgado campos como tipo de publicação e conclusão da indexação, o que impede reproduzir todos os filtros locais.
