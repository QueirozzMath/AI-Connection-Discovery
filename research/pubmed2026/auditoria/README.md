# Auditoria do ano de publicação e da disponibilidade dos descritores

Base auditada em [AI-Connection-Discovery, commit 8692cf1](https://github.com/QueirozzMath/AI-Connection-Discovery/tree/8692cf13132af1d048dd862014f6c283ac54c92f). Verifiquei os hashes Git dos arquivos fonte. Todos os testes usaram dados sintéticos. O patch vale para a ingestão via EFetch e a avaliação em JSONL. Não altera o serviço em produção, a ingestão em lote ou o catálogo DuckDB. Nenhum resultado do corpus anterior entrou nesta auditoria.

## Achados

1. Em [pubmed_ingest.py](https://github.com/QueirozzMath/AI-Connection-Discovery/blob/8692cf13132af1d048dd862014f6c283ac54c92f/pipeline/pubmed_ingest.py#L97-L109), a rotina podia atribuir a data de conclusão ao ano de publicação ausente. Também perdia anos em datas como “Spring 2001”. A correção usa o ano do fascículo ou o primeiro ano explícito em MedlineDate. Sem ano válido, o EFetch continua descartando o registro. A data eletrônica pode diferir do fascículo.
2. Em [evaluate_temporal.py](https://github.com/QueirozzMath/AI-Connection-Discovery/blob/8692cf13132af1d048dd862014f6c283ac54c92f/pipeline/evaluate_temporal.py#L52-L80), apenas o ano de publicação determina a exposição e os desfechos. O vetor de anos alimenta frequências, crescimento, grafo e rótulos. A separação entre passado e futuro é coerente com o relógio adotado, mas descritores MeSH disponíveis hoje podem ter sido atribuídos depois. A versão original também não bloqueia lacunas anuais e pode aceitar um mesmo PMID numérico e textual como registros diferentes.
3. O filtro da variante RA específica usa ramos do vocabulário contemporâneo. O modo pareado desativa o filtro de ramo nos três relógios. Os identificadores e nomes continuam contemporâneos. Mudanças de nomenclatura, exclusões e reindexações retrospectivas continuam possíveis. Não extrapolar esse diagnóstico de amostragem para o estado real do PubMed no passado.

## Uso

A partir da raiz do projeto, em uma cópia compatível com o commit citado, substitua o caminho de exemplo pelo local do patch.

```bash
git apply --check /caminho/cronologia.patch
git apply /caminho/cronologia.patch
python -m unittest discover -s tests -p 'test_temporal*.py' -v
```

Os sete testes novos estão incluídos no patch. A suíte temporal passou nos 12 testes, incluindo cinco anteriores, com Python 3.12.14, NumPy 2.3.5, SciPy 1.17.0 e scikit-learn 1.8.0. A execução integral de treino com registros reais exige uma coleta nova.

O exemplo abaixo cria um arquivo de saída novo para EFetch. É uma amostra por ramo e ano. A seleção por relevância atual pode favorecer artigos antigos reconhecidos posteriormente. Ela serve para verificar sensibilidade e integração. Para estimativa populacional, construir uma amostra prospectiva com probabilidades de inclusão conhecidas ou usar edições anuais completas. A coleta pode falhar por limites do serviço. Conferir logs e contagens, pois a presença de ao menos um documento por ano não prova cobertura suficiente.

```bash
set -e
pasta=$(mktemp -d)
echo "$pasta"
python pipeline/pubmed_ingest.py --start 1985 --end 2025 --per-cell 220 --out "$pasta/novo.jsonl.gz"
for clock in publication index revision; do
  OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python pipeline/evaluate_temporal.py \
    --corpus "$pasta/novo.jsonl.gz" --clock "$clock" --matched \
    --output "$pasta/$clock.json"
done
```

* **publication** usa o ano do fascículo. Sem opções, mantém o relógio original por compatibilidade.
* **index** usa o máximo entre publicação, ingresso no PubMed, DateCompleted e evento MEDLINE do histórico. O evento MEDLINE é um indicador aproximado. Ele não identifica a data de atribuição de cada descritor.
* **revision** acrescenta DateRevised ao máximo anterior. Uma correção editorial recente pode adiar artificialmente o artigo inteiro. É um teste de estresse e pode até inviabilizar os cortes antigos.
* **--matched** mantém apenas documentos com os quatro campos de cronologia completos em todas as execuções e desativa a exclusão por ramos atuais. As coortes de pares ainda mudam com o grafo. Para uma comparação pareada por conexão, alinhar os pares por identificador MeSH em cada corte e relatar separadamente a fração elegível em cada relógio.

O campo temporal_audit registra entradas, exclusões por data, relógio, modo pareado e uso de ramos recentes. O total de entradas começa nos PMIDs do JSONL depois dos filtros do EFetch. Arquivos antigos sem cronologia são recusados nos modos index, revision e matched. O programa bloqueia anos totalmente ausentes nas janelas de crescimento e acompanhamento. Não reduzir o horizonte silenciosamente se a amostra falhar.

**Limite da correção.** Os relógios mudam tanto as variáveis quanto o desfecho. Uma associação que aparece por revisão pode representar um artigo antigo. Para documentar disponibilidade histórica, usar versões dos registros efetivamente observáveis em cada corte, com histórico de inserções, revisões e exclusões e vocabulário daquele ano. A validade preditiva e a existência de uma descoberta científica exigem testes próprios.
