# Quando a idade de uma ponte ajuda a prever uma ligação?

[Artigo em inglês](manuscript/main.pdf) · [Exemplo visual](manuscript/toy.pdf) · [Resultados por janela](manuscript/windows.pdf) · [Reprodução](REPRODUZIR.md)

Imagine que A e C nunca apareceram juntos, mas ambos aparecem com B. Se as duas relações com B são recentes, vale priorizar a investigação de A e C? Há uma explicação concorrente. Talvez A, B e C estejam recebendo mais atenção em todas as suas relações. O experimento tenta separar esses dois efeitos.

O controle Q redistribui os pesos de recência sobre a rede histórica mantendo a força recente total de cada descritor. Para cada destino, comparamos o apoio das pontes observadas W com o apoio U calculado sobre Q. A família proposta é **Sγ = H × (W/U)^γ**, em que H usa a atividade dos extremos. Quando γ vale zero recuperamos H. Com γ igual a ½, uma razão quatro dobra o escore. Nas tabelas, W aparece como W4 e U como Q. A [derivação](manuscript/residual.tex) mostra como combinar várias pontes.

## Evidência e limites

A distribuição de 2026 forneceu 33.862.858 artigos elegíveis. Avaliamos listas completas de destinos elegíveis para 512 descritores sorteados por corte. MAP é a média da precisão média nas consultas com algum acerto possível. Uma conexão significa que um artigo recebeu ambos os descritores.

| Teste | Resultado | Interpretação |
|---|---|---|
| [Sete cortes de 1997 a 2021](extension/comparison.csv) | MAP de 0,12779 para 0,13016 em média | Ganho nos sete cortes, com IC acima de zero em cinco. As anotações foram reconstruídas com a edição atual. |
| [Janeiro a dezembro de 2026](historico/LEIA-ME.md) | 17.139 ligações em 13.795.253 candidatos direcionados. MAP de 0,03371 para 0,03739 | Δ de 0,00368, IC 95% de 0,00061 a 0,00721. As três janelas curtas incluem zero. |
| [Modelos temporais](temporal/README.md) | Em 2021, MAP de 0,0584 para S½ e 0,0673 para árvores com boosting | As adaptações de GraphMixer e TGAT usaram três sementes e histórico limitado. Um único corte não define o estado da arte. |
| [Citações no iCite](impact_residual/resumo.csv) | 116 pares na comparação com H. Diferença de 0,117 em log(1 + RCR), IC de −0,033 a 0,268 | A seleção exige acertos exclusivos e artigos pareáveis. Impacto maior permanece incerto. |
| [Várias conexões por artigo](extension/motif.csv) | 147 casos Lasker e 19 Nobel avaliáveis | A concentração das novas arestas em um mesmo descritor não distinguiu consistentemente casos e controles. |

A hipótese surgiu durante o desenvolvimento. A comparação entre versões de 2026 compartilha dados com essa etapa. Faltam arquivos anuais independentes, uma avaliação prospectiva com protocolo registrado e revisão especializada das conexões. A [revisão bibliográfica](novidade/auditoria.md) documenta precedentes. A prioridade da fórmula e uma lei geral de descobertas permanecem em aberto.

## Como verificar

Consulte [o estudo inicial](RESULTADOS.md), [o manifesto](full/manifest.csv), [a auditoria](auditoria/README.md) e [os pareamentos](ampliacao/README.md). O benchmark de 105.051 artigos ficou fora da análise. Os arquivos XML, binários intermediários e pesos dos modelos ficam fora do Git.

Após gerar os cortes conforme [REPRODUZIR](REPRODUZIR.md), execute nesta pasta em uma cópia de trabalho limpa.

```bash
python extension/residual.py
python extension/compare.py
python extension/motif.py
(cd historico && bash replicar.sh ../full)
python impact_residual/run.py
python impact_residual/avaliar.py
(cd manuscript && python illustrations.py && bash build.sh)
```

A replicação histórica requer os lotes individuais em full/data além de full/years. O script imprime o diretório temporário de saída. Para as redes neurais veja [ambiente e execução](temporal/README.md). O [protocolo de impacto](impacto/README.md) também se aplica a impact_residual, com S½ no lugar de W4. Uma nova consulta ao iCite pode alterar os valores. Para conferir os resultados publicados sem baixar dados, rode apenas compare.py, motif.py e os dois avaliar.py nos respectivos diretórios ou compile o artigo com bash build.sh em manuscript.

## Extensão para o ICML 2027

O [teste de seis variantes](alternativa/README.md) favoreceu multiplicar S½ pela raiz de 1 + p, onde p mede a fração do peso de RA com suporte repetido em ambos os braços. A MAP passou de 0,13016 para 0,13134. O [intervalo simultâneo](alternativa/simultaneous.csv) para o ganho vai de 0,00077 a 0,00159. A comparação continua exploratória.

A [avaliação temporal em seis cortes](temporal/rolling.csv) amplia os testes de TGAT e GraphMixer. A [revisão de originalidade](novidade/segunda.md) demonstra a relação com Residual2Vec. A [auditoria de versões antigas](historico/arquivos.md) documenta as restrições de acesso. O [protocolo prospectivo](prospectivo/README.md) e as [listas congeladas](prospectivo/predictions.csv) fixam o teste de 2027. Os desfechos e a revisão de especialistas permanecem pendentes.
