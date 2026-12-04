# Estado da implementação — 4 de dezembro de 2026

## Verificado nesta revisão
- 107 testes JavaScript/TypeScript, 23 testes Python e checagem de tipos passaram.
- Resumos estruturados, caracteres XML, tipos de publicação e retratações são tratados na recuperação do PubMed.
- O piso bibliográfico contabiliza resumos utilizáveis. Consultas, data de recuperação e tipos de publicação aparecem nas referências e no PDF.
- Vereditos exigem referências compatíveis. PMIDs inventados em texto, links canônicos e listas são rejeitados. Tradução preserva números, sinais e percentuais.
- Transporte gratuito SSE testado com fragmentação, UTF-8, truncamento, erros e quota. A tentativa real de relatório recebeu quota, sem saída científica validada.
- PDF direto com referências clicáveis e fonte incorporada. Parecer e referências conferidos no navegador.
- Manuscrito em inglês revisado, com 11 páginas, resultados completos dos 15 métodos, incerteza pareada, calibração e figura. PDF, CSV, fontes e pacote Overleaf em research/icml2027. Entrada Overleaf: main_en.tex.
- O benchmark retrospectivo abrange 320 mil pares em quatro cortes. O filtro específico reduz a AP frente a RA em todos os cortes; não há evidência de superioridade científica dos agentes.

## Trabalho restante
1. Validar geração científica completa em serviço gratuito disponível e avaliar profundidade, interpretação e coerência dos pareceres com pesquisadores.
2. Executar ablações dos agentes, sondas de vazamento de pré-treino e avaliação cega/prospectiva. O transporte e os testes de esquema não medem qualidade científica.
3. Provisionar hospedagem persistente e ingerir a baseline completa do PubMed. O usuário adiou a configuração da VM; a busca remota funciona, mas o mapa permanece uma amostra de 105.051 artigos.
4. Autenticar e executar tarefas reais NeuriCo no backend persistente. A integração de planejamento e as ferramentas de instalação não equivalem a uma execução experimental.
5. Revisar requisitos oficiais do ICML 2027 quando disponíveis e completar os experimentos necessários antes de submeter. Nenhuma submissão foi realizada. A fonte histórica em português não foi atualizada nesta revisão.

## Entrega e sincronização
A publicação do Site e a sincronização de sites/agentes e main devem ser confirmadas pelo resultado das operações e pela comparação dos blobs. O usuário autorizou o merge em main. Preservar a identidade de hospedagem de cada projeto e o histórico publicado.
