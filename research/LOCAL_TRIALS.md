# Experimentos locais de exploração e leitura do grafo

A execução de referência usou Python 3.12 em CPU x86-64. Nenhuma chamada de inferência paga, chave pessoal ou envio dos artigos a um provedor é necessário. Os pesos são públicos, com licença Apache 2.0 declarada nos cartões dos modelos. Os comandos abaixo partem da raiz do projeto. O diretório externo evita colocar pesos no Git. O download ocupa aproximadamente 750 MiB.

```bash
python -m venv ../env-lbd
source ../env-lbd/bin/activate
CC=gcc CXX=g++ CMAKE_BUILD_PARALLEL_LEVEL=4 python -m pip install -r research/local-requirements.txt
mkdir -p ../models
curl -fL https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf -o ../models/qwen.gguf
curl -fL https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF/resolve/main/SmolLM2-360M-Instruct-Q4_K_M.gguf -o ../models/smol.gguf
curl -fL https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/main/onnx/model_quint8_avx2.onnx -o ../models/mini.onnx
curl -fL https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/main/tokenizer.json -o ../models/tokenizer.json
sha256sum -c research/local-models.sha256
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python pipeline/gap_trial.py
python pipeline/gap_portfolio.py
python pipeline/bridge_controls.py
python pipeline/agent_probe.py prepare
python pipeline/agent_probe.py smol
python pipeline/agent_probe.py qwen
python pipeline/check_agents.py
python pipeline/order_control.py
```

Os modelos executam localmente após o download. O script de preparação usa os recibos versionados de path_trial.py. A última etapa audita os resultados arquivados sem carregar os pesos. A amostragem é determinística, mas a quantização e diferenças numéricas entre CPUs e compiladores podem mudar tokens e posições próximas. O texto livre curto dos modelos não passou por revisão científica. Trate-o como dado experimental.

## Métricas e limites

- [Henry e McInnes](https://doi.org/10.1186/s12859-019-2989-9) comparam contagem de intermediários (LTC), associação indireta e cossenos. Implementamos LTC como contagem de vizinhos comuns no grafo induzido. [LION LBD](https://doi.org/10.1093/bioinformatics/bty845) discute alternativas como contagem, Jaccard e medidas de associação. [Preiss e Stevenson](https://doi.org/10.1186/s12859-017-1641-9) analisam o efeito dos filtros. [Moreau](https://doi.org/10.1093/bioinformatics/btad090) discute limitações da coocorrência como aproximação da descoberta.
- A prioridade proposta ordena pares sem ligação direta, com pelo menos uma ponte apoiada por dois PMIDs de cada lado. O componente de exploração multiplica a dispersão entre regressões pela distância semântica normalizada. Uma ponte específica recebe bônus de 25%. O fator é heurístico. A análise de sensibilidade posterior multiplica o componente de exploração por 1 − exp(−nA nC / N), uma medida de oportunidade histórica sob independência, com nA e nC contagens de artigos por extremo e N o total histórico. Não é um teste de significância. A ausência de coindexação na amostra não prova uma lacuna científica.
- Em gap_trial.json, os modelos usam treino em t−4 com desfechos até t. O benchmark temporal anterior usa treino em t−8 e calibração em t−4. Compare métodos dentro do mesmo desenho. AP é calculada sobre todos os pares. Hits são os positivos nos primeiros 100. Grounded conta pares com ponte estrita, groundedHits exige também um positivo futuro. Gap é a média de 1 − cosseno nos primeiros 100. A reamostragem por vértice quantifica a sensibilidade condicional da AP sem retreinar. O bootstrap usado para treinar as regressões reamostra pares e tem finalidade diferente.
- Em agent_cases.json, cada tema A ou B é associado aos identificadores de artigos L1 a R3. Os rótulos são balanceados, com a mesma ordem nas duas condições. A resposta correta satisfaz o critério de duas incidências em cada lado. Os registros agent_smol.json e agent_qwen.json guardam decisões, margens de logits A menos B, texto gerado e custos de entrada. O primeiro token é restrito a A ou B. O conector inglês “because” é fornecido antes da continuação livre de até 24 tokens. A revisão recebe a conversa anterior. O revisor usa os mesmos pesos e não representa um segundo especialista independente.
- Em agent_summary.json, both exige ao menos uma referência válida por lado para a escolha inicial e nenhum identificador inválido. Complete exige duas por lado. Apenas IDs explícitos L ou R seguidos de algarismos são reconhecidos. AUC das margens é um diagnóstico posterior de viés de posição. O teste binomial bilateral nos discordantes corresponde ao teste exato de McNemar e pressupõe independência entre tarefas. Os cortes reutilizam literatura.
- O grafo exibido é um subgrafo de incidência dos candidatos nos seis documentos. A condição textual também usa documentos selecionados por PS. Uma contagem determinística resolve a tarefa com o grafo e serve como controle. O experimento mede leitura de evidência, sem demonstrar formulação de mecanismos nem benefício da colaboração entre modelos.

## Diagnósticos adicionais

A avaliação usa 2006, 2010, 2014 e 2018 como cortes. A semente base da análise principal é 17. Os arquivos gap_trial_31.json e gap_trial_53.json repetem a amostragem e o treino. A soma de acertos nas 12 listas de cem posições pode contar o mesmo par mais de uma vez. Os resultados de exploração não são validação externa. O teste de incerteza por vértices foi executado apenas na semente principal. A regressão simples usa dez atributos estruturais e de histórico. O controle baggedGraph agrega as previsões de 32 regressões sobre os mesmos atributos. O híbrido usa também o cosseno dos nomes preferidos MeSH. A distância taxonômica trata o primeiro caractere da posição como categoria e cada componente separado por ponto como outro nível.

Para conferir a contribuição de um modelo de linguagem, use também o controle bridge_controls.py. Entre as duas opções, ele calcula o segundo maior cosseno em cada lado, toma o menor dos dois valores e escolhe o maior resultado. A comparação usa o mesmo conjunto de títulos truncados e as mesmas opções. Os controles não usam treinamento adicional. O TF–IDF é ajustado separadamente para cada tarefa.

O diagnóstico order_control.py foi introduzido depois de observar preferência por A. Ele mede a margem entre os logits de A e B no primeiro passo com opções invertidas, inclusive na representação do grafo. A diferença entre a margem original e a invertida, dividida por dois, estima a preferência pelo conteúdo sob uma hipótese de viés aditivo constante. A escolha por margem corrigida é uma análise de sensibilidade. A justificativa e a revisão não são regeneradas. Execute com --score-only para reprocessar as margens salvas. O relatório principal mantém os acertos das decisões originais.

Referências dos pesos e codificador

- [SmolLM2](https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF)
- [Qwen2.5](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF)
- [MiniLM](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2)

## Uso das listas de exploração

O arquivo [gap_portfolio.csv](results/gap_portfolio.csv) registra as 100 primeiras posições em cada corte da semente 17. As colunas A, B e C são identificadores MeSH. AB1 e AB2 documentam o primeiro braço. BC1 e BC2 documentam o segundo. Cada conjunto exige quatro PMIDs distintos até o corte. A preferência é pela ponte estrita de menor grau, seguida de desempate pelo identificador. Na ausência de ponte estrita, strict é False e a ponte fornecida serve apenas para auditoria. O escore pode ultrapassar um porque expressa prioridade. Nenhum escore representa chance de êxito clínico.

Na coluna cosine, valores maiores indicam nomes mais próximos no MiniLM. A coluna ra acumula a contribuição de todos os vizinhos comuns, portanto o valor não deriva exclusivamente da ponte exibida. Para reproduzir uma decisão histórica, leia os PMIDs antes de procurar publicações posteriores. Não trate coindexação como suporte de uma afirmação causal.
