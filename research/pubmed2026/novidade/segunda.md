# Auditoria da originalidade de Sγ

## Parecer

O antecedente mais próximo encontrado foi [Residual2Vec, Kojaku et al., NeurIPS 2021](https://arxiv.org/abs/2110.07654). A razão logarítmica de contextos observados e de referência aparece na equação 13 e na equação 22 do suplemento. A especialização abaixo mostra a proximidade matemática. A contribuição a investigar é o uso de uma referência temporal com margens recentes e suporte histórico, seguido da correção direta do ranking de H. Evitaria reivindicar a invenção de razões residuais, do balanceamento ou de passeios de dois passos.

## Equivalência e limites

Sejam N as contagens históricas simétricas sem diagonal, M as contagens com decaimento e Q a projeção de N com as mesmas somas de linha s de M. Considere somente vértices com força positiva. Para X igual a M ou Q, defina

    d_i = max(1, s_i)
    D = diag(d)
    P_X = D⁻¹ X
    F(X) = X D⁻¹ X = D P_X².

Logo, nos pares elegíveis e para a solução exata do balanceamento,

    log Sγ(i,j) = log H(i,j) + γ [log (P_M²)ij − log (P_Q²)ij].

Sem piso, P é a transição de um passeio aleatório. Com piso, complete cada linha com probabilidade 1 − s_i/d_i de ir para um estado absorvente adicional. As entradas originais de P² continuam idênticas às probabilidades de chegar aos destinos originais após dois passos. A identidade não exige ignorar vértices raros. Se o solver convergir apenas aproximadamente, a interpretação probabilística vale para o limite exato e é preciso informar a tolerância. A identidade algébrica vale sempre que se usa D comum.

Em uma janela uniforme de um e dois passos, o contexto é (P + P²)/2. Para candidatos sem aresta, o termo Pij é zero em ambas as redes. O fator 1/2 cancela. Portanto, o incremento logarítmico coincide exatamente com o contraste de contextos de Residual2Vec **ao escolher esses dois processos como entrada e referência**, antes de truncamento e fatoração. O artigo de Kojaku et al. estuda embeddings e modelos de referência, incluindo modelos de blocos corrigidos por grau. O presente uso mantém sinais negativos, fixa um controle histórico específico e aplica o contraste sem compressão a uma heurística prévia. A equivalência é entre operadores. Ela não estabelece que os autores tenham proposto esta escolha de Q ou Sγ.

Outro detalhe é que S½ = √(H S₁). A meia potência interpola em escala logarítmica entre a base e sua correção integral. A fórmula por si só não implica otimalidade, razão de chances de descoberta ou calibração probabilística.

## Duas previsões que podem ser verificadas

1. **Conservação sem piso.** Sobre todos os destinos, incluindo a diagonal e pares já observados, F(X)1 = X diag(s)⁻¹ s = s. Assim, para cada origem, a média de W/U ponderada por U é exatamente um sobre o suporte positivo. O excesso redistribui massa. Restringir aos pares inéditos ou impor o piso em forças pequenas pode romper a igualdade. Um teste numérico deve conferir a identidade antes de filtrar candidatos.
2. **Regiões sem sinal residual.** Escreva δ para as diferenças M − Q nas arestas não orientadas e B para a matriz de incidência com dois valores +1 por coluna. Então Bδ = 0. Numa árvore, retirar folhas sucessivamente força δ = 0. Numa componente com um único ciclo ímpar, após retirar as folhas, alternar os sinais ao longo do ciclo também força δ = 0. Um ciclo par já admite perturbações alternadas não nulas com as mesmas margens. Portanto, Sγ se reduz a H nas duas primeiras classes. O tamanho do espaço possível de variação é m − n + 1 em uma componente conexa bipartida e m − n nas demais, onde m e n são os números de arestas e vértices. Isso decorre de Bᵀx = 0 exigir sinais alternados em cada aresta. A possibilidade de variação não garante ganho de previsão.

## Comparações prioritárias

- Manter H fixo e comparar Q com a referência sem restrição histórica Q₀ = ssᵀ / Σs, que admite laços e ligações inéditas. Comparar contextos de exatamente dois passos em ambos os casos. O cancelamento do primeiro passo deixa de valer para Q₀. Essa ablação mede conjuntamente o efeito do suporte e das contagens históricas.
- Para distinguir esses dois efeitos, balancear também a matriz binária de suporte histórico para as mesmas forças. Comparar os três controles com o mesmo γ. Relatar os casos de U muito pequeno, a sensibilidade ao piso e a concentração das contribuições por ponte.
- Comparar a correção assinada com a versão que substitui log(W/U) por max(0, log(W/U)), motivada pela equação 27 do suplemento de Residual2Vec. Essa ablação testa o valor de rebaixar candidatos. Não reproduz o modelo completo de embeddings.
- Avaliar a regra fixa em dados externos, com candidatos e orçamento idênticos. O controle Q é uma matriz determinística. Em geral, F(E[X]) difere de E[F(X)] por produtos correlacionados. A razão não é um teste de significância contra um conjunto aleatório de grafos.

## Fontes e alcance

A leitura do [texto de Residual2Vec](https://arxiv.org/pdf/2110.07654) e do [repositório dos autores](https://github.com/skojaku/residual2vec) sustentou a comparação direta. Para os demais antecedentes, foram verificados título, autoria, ano e DOI na Crossref. Os links abaixo delimitam a anterioridade de cada tema.

- [Csiszár, 1975](https://doi.org/10.1214/aop/1176996454), geometria de divergência I e minimização.
- [Knight, Ruiz e Uçar, 2014](https://doi.org/10.1137/110825753), escalonamento matricial com preservação de simetria.
- [Liu e Lü, 2010](https://doi.org/10.1209/0295-5075/89/58007), previsão de links com passeio aleatório local.
- [Liu e Deng, 2009](https://doi.org/10.1016/j.physa.2009.05.021), alocação de recursos ponderada pelo tempo em rede usuário–objeto.

Esta busca dirigida por modelos nulos, vizinhos comuns, passeios locais, embeddings residuais e balanceamento não é uma revisão sistemática. Nenhuma fonte consultada estabeleceu prioridade sobre a combinação completa. Isso deixa seu ineditismo em aberto.
