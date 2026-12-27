# Artigos selecionados pela Fundação Lasker

A unidade observada é o artigo incluído pela Fundação Lasker em uma seção *Key publications* ou *Selected publications*. Essas bibliografias incluem antecedentes, revisões e trabalhos posteriores à descoberta, além dos trabalhos centrais. O reconhecimento é atribuído à contribuição dos pesquisadores. Não se pode concluir que a publicação individual tenha sido premiada ou que cada par MeSH seja uma descoberta.

## Fontes e cobertura

- `coletar.py` consulta as primeiras sete páginas, com 20 entradas por página, da [API pública da Fundação Lasker](https://laskerfoundation.org/wp-json/wp/v2/winners?per_page=20&page=1&_fields=title,link,content,year_of_award&orderby=date&order=desc). Identifica o ano pela taxonomia do registro anual, retém seções de publicações selecionadas ou chave e parágrafos com ano entre parênteses. As 687 referências extraídas de 66 páginas temáticas estão em `referencias.tsv`. A posição começa em 1 após o cabeçalho.
- `resolver.py` procura cada referência entre registros MED do [Europe PMC](https://europepmc.org/RestfulWebService). Faz consultas em lotes por ano e até quatro palavras longas do título. Para aceitar, exige uma correspondência única entre os candidatos encontrados, o primeiro elemento normalizado do sobrenome inicial, ano e similaridade mínima de 0,94. Compara o título normalizado ao prefixo de igual comprimento da referência após o ano, com `difflib.SequenceMatcher` após remover espaços, acentos e caracteres fora de a–z e 0–9. Repete a verificação nos metadados [PubMed EFetch](https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi). Entre os incluídos, 454 títulos coincidem integralmente após normalização. O método pode perder ou confundir referências, sobretudo títulos breves ou com transcrição diferente.
- `auditoria.tsv` registra o resultado de cada referência. Foram incluídos 487 PMIDs distintos, com 6.892 atribuições de descritores em `mesh.tsv`. Houve 120 referências sem correspondência, três ambíguas, 23 reprovações na conferência EFetch, dez ocorrências coincidentes com a seleção Nobel anterior, 40 repetições e quatro sem MeSH. A primeira ocorrência elegível define o grupo em caso de repetição. A exclusão por PMID não elimina a possível sobreposição de temas ou de autores com o Nobel.
- `casos.tsv` abrange artigos publicados entre 1947 e 2024, de 65 páginas de premiações entre 1998 e 2026. Os links individuais para a bibliografia e o registro PubMed permitem auditoria. Das publicações, 352 pertencem ao período de pareamento a partir de 1985, distribuídas por 60 páginas. A amostra resulta da cobertura e do formato das páginas, sem garantia de exaustividade. A coluna `uis` contém a indexação atual, inclusive termos retrospectivos.

## Comparadores

`candidatos.py` consulta até 300 registros por combinação de ISSN e ano no Europe PMC, na ordem padrão. Aplica `SRC:MED AND ISSN:{issn} AND PUB_YEAR:{ano} AND HAS_ABSTRACT:Y AND PUB_TYPE:"Journal Article" NOT PUB_TYPE:Review`. Congela em `candidatos.tsv` o conjunto resultante, removendo os PMIDs Nobel conhecidos e as correspondências únicas Lasker. A busca requer resumo somente dos controles. Essa assimetria e a ordenação da API podem causar viés. Outros artigos importantes podem integrar os controles.

`parear.py` compila `contar.cpp` e lê os registros locais de `../full/years/` e o vocabulário de `../full/vocab.tsv`. Exclui também candidatos ambíguos identificados. Exige coincidência do ano de publicação local com o da referência e o do controle. Nos dois lados exclui revisões e registros com outras flags, e exige pelo menos dois descritores distintos com ano de introdução anterior ao da publicação. Seleciona até dez controles em ordem crescente de diferença absoluta nessa contagem, com diferença máxima de dois e desempate determinístico pelo SHA-256 de `caso/controle`. O mesmo controle pode integrar conjuntos diferentes. O grupo corresponde à página temática do prêmio. Há dependência entre artigos de um grupo e potencial dependência entre grupos por reuso de controles. A filtragem temporal não recupera as versões originais da indexação.

`controles.tsv` contém caso, controle e grupo. `auditoria_controles.tsv` contém uma linha para cada caso desde 1985, incluindo casos sem controles. A coluna `ano_indexacao` é o máximo entre ano de publicação, conclusão e entrada MEDLINE da base local. Comparações entre artigos usam o ano de publicação.

## Reprodução

Com Python 3.11+, curl e g++ com C++17, execute dentro de `ampliacao/` após a preparação da base local completa pelo programa `../full/resolve`.

```sh
python parear.py
```

Para reconsultar as fontes externas, execute antes `python candidatos.py` na mesma pasta. O comando também executa a coleta e a resolução e sobrescreve os TSV de entrada. Usa cache em `/tmp/lasker-referencias`. As bibliografias, a paginação, a ordem de busca e a indexação são mutáveis. Para replicar a análise, prefira os TSV fornecidos. As rotinas usam os dois catálogos Nobel em `../casos.tsv` e `../casos_extra.tsv` para exclusão e não usam o corpus exploratório.
