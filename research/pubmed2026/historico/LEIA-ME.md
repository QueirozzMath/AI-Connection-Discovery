# Teste com versões reais do PubMed em 2026

## Resultado principal

A pergunta é se um par ausente na edição inicial do PubMed 2026 aparece na versão acumulada até 26 de dezembro. Os rankings usam apenas a edição inicial, sem incorporar atualizações da NLM na construção das variáveis. É um teste retrospectivo por versão, com fórmula fixada antes do cálculo deste contraste. Não é uma previsão pública registrada em janeiro. O desenvolvimento anterior teve acesso à versão final do banco. A variável de interesse é coindexação, não relevância de uma descoberta.

A edição inicial reuniu 39.994.988 registros, dos quais 32.965.787 passaram pelos filtros. O grafo de 46.657.198 arestas não orientadas gerou 13.795.253 pares ordenados elegíveis em 512 consultas. O primeiro desfecho inclui qualquer ligação na versão final. O segundo exige pelo menos um artigo publicado em 2026, sem marcação de tipo Review e com PMID que não constava em nenhum registro bruto da versão inicial. Esse subconjunto reduz o efeito de revisões de indexação. Não elimina duplicação de estudos ou todos os tipos de revisão.

| Desfecho | Positivos | Consultas com positivos | AA | RA | W4 | H | H × √(W4/Q) | Δ ante H, IC 95% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Toda ligação | 17.139 | 454 | 0,015451 | 0,018023 | 0,027480 | 0,033713 | 0,037392 | 0,003679 [0,000613, 0,007205] |
| PMID novo de 2026 | 13.304 | 439 | 0,013555 | 0,016097 | 0,024134 | 0,028957 | 0,032103 | 0,003146 [0,000238, 0,006235] |

O residual ganhou de H em 333 das 454 consultas avaliáveis no primeiro desfecho. Entre os 100 primeiros de cada consulta, obteve em média 2,854 acertos, ante 2,678 de H. Essa diferença de 0,176 corresponde a 90 acertos adicionais nas 512 consultas e teve intervalo de 0,094 a 0,268. Já nos 20 primeiros, a diferença de precisão foi 0,00137 [−0,00068, 0,00352]. Para uma equipe que só consegue inspecionar 20 sugestões, o ganho ainda é incerto.

## Definições e decisões

Os arquivos são os [lotes da edição inicial](https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/) 0001–1334 e as [atualizações da NLM](https://ftp.ncbi.nlm.nih.gov/pubmed/updatefiles/) 1335–1779. O índice do FTP marca o último lote da edição inicial em 29 de janeiro e o primeiro incremento em 30 de janeiro. Os dados em si podem anteceder a data do arquivo. Cada versão foi resolvida por último evento do PMID, com remoção de excluídos, retratados e registros sem datas ou descritores válidos. O ano operacional é o máximo entre publicação, MEDLINE e conclusão. A data de introdução do descritor deve respeitar esse ano. A nomenclatura e as datas vêm do vocabulário de 2026 congelado no projeto, consultado retrospectivamente. As conexões omitidas por esses critérios não são ausências garantidas no PubMed. O grafo induzido inclui descritores com pelo menos 12 PMIDs. A elegibilidade exige ao menos uma ponte com dois PMIDs em cada braço. Artigos que carregam o tipo Review entram no grafo.

Para cada artigo de ano t, o peso é 2^((t−2026)/4). O ano continua sendo a unidade do decaimento, mesmo nas análises trimestrais. Se n representa contagem de coindexações, w representa soma dos pesos, s representa soma de w por vértice e r representa a média dos pesos dos artigos que contêm o descritor, então:

* H(a,c) = RA(a,c) × √(rₐ r𝚌). RA soma inversos de graus das pontes e AA soma inversos dos logaritmos dos graus.
* W4(a,c) = Σᵦ wₐᵦ wᵦ𝚌 / max(1, sᵦ). W0 usa contagens sem decaimento e suas somas.
* Q aplica a fórmula de W4 a pesos ajustados nᵢⱼ fᵢ fⱼ, com fatores positivos escolhidos por balanceamento simétrico para reproduzir s. O erro relativo máximo ficou abaixo de 10⁻⁵.
* Residual = H × √(W4/Q). As somas incluem todos os vizinhos comuns dos pares elegíveis.

A consulta é o descritor de origem. A seleção usa embaralhamento de C++ com mt19937 e semente 2769. Pares invertidos podem aparecer em consultas distintas. A AP agrupa empates. A MAP omite consultas sem positivos. Precisão nos 20 primeiros e acertos nos 100 incluem todas as consultas e usam desempate pseudoaleatório idêntico entre os métodos. Os intervalos são percentis de 5.000 reamostragens pareadas de consultas, semente 2841. Dependência entre consultas por artigos compartilhados, escolha prévia de métodos e múltiplas comparações limitam a interpretação confirmatória.

## Disponibilidade de versões anteriores

Na consulta, o caminho da edição 2025 no [FTP atual](https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/pubmed25n0001.xml.gz) devolveu 404. O [MEDLINE 2017 em ir_datasets](https://huggingface.co/datasets/irds/medline_2017) expõe título, identificador e resumo. Os [arquivos do BioASQ](https://participants-area.bioasq.org/datasets/) têm rótulos MeSH anuais, mas o download de 2022 abriu o login. A consulta ao catálogo de tabelas do BigQuery exigiu OAuth. Não identifiquei uma série anual equivalente no [registro da AWS](https://registry.opendata.aws/). Essas limitações de acesso não demonstram ausência de arquivos históricos. O teste só cobre o ciclo de 2026.

## Reprodução

Cada tabela anchors.csv guarda as métricas por consulta, inclusive as sem desfecho. Em uma pasta extraída do ZIP, rode `python analise.py` ou, em uma subpasta trimestral, `python ../analise_trim.py` para reproduzir tabelas e intervalos sem o PubMed. Foram usados Python 3.12, NumPy e pandas. Para recriar os grafos, gere a pasta full do projeto com os lotes do manifest.csv e rode `bash replicar.sh /caminho/absoluto/full` na raiz extraída. É necessário Linux, g++ com C++17 e espaço adicional para as versões. O script trabalha em pasta temporária. Os dados de artigo não estão incluídos.

## Três intervalos curtos por versão

Para cada janela de 90–92 dias, o ranking usa somente os registros vigentes na origem, e o rótulo é calculado com os registros vigentes ao fim do período. A data de corte segue o diretório FTP. Os lotes finais de cada versão são 1334, 1430, 1557 e 1702. As 128 consultas foram sorteadas de novo entre termos elegíveis usando a mesma semente em cada origem. As âncoras podem mudar de trimestre para trimestre. A primeira janela utiliza as 128 primeiras consultas da análise principal com previsões idênticas e novos rótulos. Para estimar o efeito de reduzir o horizonte sem trocar as consultas, comparei também o resultado de dezembro nessa mesma seleção de janeiro. Em 117 consultas válidas, o residual alcançou MAP de 0,035923 contra 0,028689 de H, diferença de 0,007234 [0,001279, 0,015644]. A comparação está em mesmas_consultas.csv, reproduzível com python mesmos.py.

| Versões | Pares ordenados | Positivos | Consultas válidas | H | Residual | Diferença e IC 95% |
|---|---:|---:|---:|---:|---:|---:|
| 29 jan a 30 abr | 3.451.341 | 899 | 90 | 0,024111 | 0,023376 | −0,000734 [−0,002498, 0,000729] |
| 30 abr a 30 jul | 3.438.890 | 1.427 | 104 | 0,014055 | 0,012766 | −0,001289 [−0,006933, 0,002030] |
| 30 jul a 30 out | 3.471.054 | 1.090 | 92 | 0,022085 | 0,030157 | +0,008071 [−0,005628, 0,028661] |

O sinal da diferença em MAP mudou e os três intervalos cruzaram zero. A variação média nos acertos entre os 100 primeiros foi positiva nos três períodos (+0,094, +0,063 e +0,086). No teste restrito a PMIDs novos de 2026, o residual teve MAP ligeiramente menor que H nas duas últimas janelas. As comparações detalhadas estão em janelas.csv. As janelas curtas compartilham artigos históricos e integram o mesmo ciclo usado no teste principal. O padrão observado recomenda testar a dependência do horizonte em outros ciclos antes de fixar um prazo de revisão.
