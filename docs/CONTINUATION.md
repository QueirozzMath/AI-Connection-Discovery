# Estado da implementação — 3 de dezembro de 2026

O escopo completo foi estimado em 72%. A plataforma ainda exige testes reais de geração e avaliação humana dos pareceres para sustentar afirmações de qualidade científica.

## Implementado e verificado
- Filtro por seis objetivos de pesquisa, usando MeSH e mapeamentos oficiais de ações terapêuticas de 2026.
- Pontes acima do percentil 90 excluídas. Seleção com mínimo de duas coindexações por braço, diversidade por objetivo e limite de seis candidatos por ponte principal nos recortes exportados.
- Leituras por ligação com trecho literal validado contra o resumo e PMID. O formato novo ainda precisa de teste end-to-end com o provedor gratuito.
- Exportação por impressão de um documento dedicado, incluindo referências e veredito quando presente. O usuário escolhe Salvar como PDF no navegador. O fluxo de impressão ainda precisa de QA visual.
- Pesquisa paginada no índice remoto do PubMed, disponível fora do corpus local.
- Conversão incremental XML → Parquet ZSTD com revisões, exclusões, checksums e limite de memória. Teste sintético confirmou revisão e exclusão. A baseline completa ainda não foi ingerida.
- Avaliação retrospectiva de 320 mil pares, incluindo heurísticas, GBM, regressão logística, GCN, node2vec, TransE monorrelação e subgrafos DRNL com GCN. Scripts e resultados estão em research/EVALUATION.md e research/results/temporal.json.
- 96 testes JavaScript/TypeScript e 23 testes Python passaram, além da checagem de tipos.
- Manuscrito de trabalho em inglês com fonte LaTeX, resultados novos e histórico em research/icml2027. Requer revisão de todas as páginas e referências antes de submissão.

## Próxima sessão
1. Executar geração real gratuita com o novo schema de leituras, testar tolerância a recusas e cotas, avaliar conteúdo e prevenir respostas rasas.
2. Melhorar a curadoria da base, selecionar evidências independentes e contraditórias e verificar coerência mecanística. A correspondência literal do trecho verifica proveniência, não a correção da interpretação.
3. Exibir o benchmark novo na aba de avaliação. Os painéis existentes mostram métricas históricas e já possuem aviso de escopo.
4. Testar impressão longa, paginação, citações, tradução das leituras e persistência.
5. Planejar hospedagem persistente para DuckDB/Parquet, baseline e atualizações. O mapa segue baseado em amostra, mesmo com busca remota integral.
6. Completar ablações de agentes, sondas de vazamento e revisão cega por especialistas. Usar o protocolo para testar se a seleção aumenta interesse e utilidade.
7. Revisar o manuscrito completo, bibliografia, estilo ICML, limitações e proveniência. Não foi submetido ao ICML.
8. Finalizar sincronização e merge no GitHub. A primeira tentativa de create_blob foi interrompida por revisão automática indisponível por falta de créditos. Dois blobs isolados foram criados, sem alteração de branch. Não contornar a revisão. O usuário autorizou o merge em main.
9. Ao integrar main, preservar diferenças independentes e identidade Sites de cada projeto. Main e sites/agentes estavam divergentes em quatro commits cada antes das mudanças.

## Continuação desta sessão
- O teste real recuperou cinco artigos com resumos para ligações de materiais odontológicos até 2018. O provedor gratuito retornou limite de uso após falha transitória. A validação de geração completa permanece pendente.
- A nova avaliação temporal foi ligada à interface de Métricas, com AP, AUROC e Brier por método.
- O acesso de escrita ao GitHub voltou a responder. Confirmar o estado final do merge pelo histórico de commits.


## Encerramento técnico da rodada atual
- Merge na main confirmado no commit 965911f9e826480c6d9d0e9a1a34d9bf42ed7a68. PR #5 integrado. O código dos dois ramos foi comparado, com a identidade de hospedagem específica de cada projeto.
- PDF passou de impressão para download direto. Teste gerou 22 páginas com fonte incorporada, português, símbolos gregos, rodapé e link canônico de PMID. A primeira página foi conferida visualmente.
- O teste gratuito repetido recuperou cinco artigos e recebeu HTTP de quota. O formato novo ainda não teve geração científica completa real validada.
- Total atual de testes da aplicação 97, com mais 23 testes Python e checagem de tipos.

## Dependências externas para concluir o objetivo integral
- Disponibilidade de inferência gratuita: o endpoint OVHcloud está retornando quota ao ambiente. A aplicação conserva tratamento de erro e o par selecionado. Um provedor gratuito com credencial da plataforma pode ser configurado quando disponível.
- Espelho completo do PubMed: o servidor web usa Cloudflare Workers com 128 MB por isolate. A execução persistente de DuckDB e a baseline completa exigem um servidor analítico e armazenamento próprios. Nenhum servidor persistente foi provisionado nesta sessão.
- Validação científica: métricas retrospectivas de coindexação foram executadas. Avaliação cega de coerência, interesse, originalidade e utilidade por pesquisadores ainda está pendente.
- Manuscrito: o PDF e o LaTeX são uma versão de trabalho. A revisão integral das referências e páginas, ablações com agentes reais e avaliação prospectiva permanecem pendentes. Nenhuma submissão à conferência foi realizada.
