# AI providers

The Agents page supports three modes across generation, later-literature verification and output translation. API keys and connection settings stay in React memory; only selected connections and validated outputs are persisted in sessionStorage. Provider changes remove the active credential.

## Como gerar uma hipótese

A versão antiga do projeto usava o [gateway do Lovable](https://docs.lovable.dev/integrations/ai). O Lovable fornecia a chave do projeto no servidor e contabilizava o uso no workspace. O [commit de migração](https://github.com/QueirozzMath/AI-Connection-Discovery/commit/0e33873) removeu essa integração. Exportar o código não transfere o serviço nem os créditos.

Na aba **Agentes**, selecione uma recomendação. Aguarde a confirmação de dois PMIDs distintos com resumo utilizável por ligação e da diversidade mínima do caminho. Se houver erro na consulta ao PubMed, use **Verificar novamente**. Se os artigos forem insuficientes, mude a ponte ou o período. A troca de provedor não resolve falta de evidência.

- **Gratuito → Automático** tenta gerar o parecer em uma etapa. A opção de rascunho ativa duas etapas e pode consumir mais cota. Quando o conjunto gratuito se esgota no modo automático de uma etapa, o servidor cria uma previsão bibliométrica separada e mostra os motivos das tentativas. Um parecer científico válido que rejeite a hipótese é preservado.
- **Gratuito → Bibliométrica** dispensa a IA e consulta o PubMed. A hipótese prevê se a coindexação futura dos extremos será mais frequente com a ponte do que sem ela. Os resumos permitem contar registros exclusivos, identificar sobreposição de PMIDs e selecionar citações literais. O mesmo conjunto gera a mesma previsão. Não há estimativa de confiança ou novidade, inferência mecanística nem veredito automático. A comparação proposta requer contagens independentes. A investigação experimental P0 é uma ação separada e continua usando IA.
- **Gratuito → Ollama** aparece quando o servidor tem um modelo local configurado. Use um computador que execute o servidor da aplicação e o [Ollama](https://docs.ollama.com/faq) juntos. Instale um modelo compatível com [saída estruturada](https://docs.ollama.com/capabilities/structured-outputs), por exemplo com `ollama pull qwen3:8b`. Configure `OLLAMA_NO_CLOUD=1` e um contexto adequado ao dossiê, por exemplo `OLLAMA_CONTEXT_LENGTH=65536`, no serviço do Ollama. Inicie a aplicação com `AI_OLLAMA_MODEL=qwen3:8b npm run dev`. O computador precisa de memória e velocidade suficientes. A aplicação verifica o modelo em `127.0.0.1:11434/api/show` antes de enviar os artigos. O endereço é fixo e a falha não transfere a solicitação a outra IA. Um Worker hospedado não acessa o Ollama de quem está visitando a página.
- **Minha IA** usa o modelo e a chave da conta selecionada. Confira o acesso ao modelo e a cota diretamente no provedor. A assinatura de um aplicativo de chat pode não incluir créditos de API. Nunca copie chaves para o código ou para variáveis `VITE_*`.

Os provedores remotos recebem o dossiê. Evite dados confidenciais. A bibliometria e o Ollama ainda dependem das fontes de literatura e da rede do atlas. O botão principal, a verificação posterior e a investigação P0 têm finalidades diferentes.

## Free default

The anonymous pool includes OVHcloud's anonymous OpenAI-compatible endpoint with `Meta-Llama-3_3-70B-Instruct`. The optional Kilo gateway uses only anonymous free routes when enabled (`AI_DISABLE_KILO=0`, use `1` to disable). Its quota is shared. Anonymous OVHcloud access is subject to the provider's shared per-IP, per-model quota (currently two requests/minute); this is not unlimited production capacity.

An optional server-side `OPENROUTER_API_KEY` enables `openrouter/free`, constrained to zero prompt/completion price, followed by OVHcloud on failure. Both automatic mode and manual free-model preference fall back to other catalogued free language models on quota, unavailable model, malformed response, or transient failure. At most six non-quota inference attempts and twelve total HTTP requests fit in one 170-second deadline (or a shorter stage-specific budget); HTTP 429 gates do not consume the inference allowance, but every request is bounded and each independent quota is respected; the same full evidence dossier is retained. Per-model OVHcloud cooldowns honor Retry-After; the OpenRouter shared free-tier cooldown covers all of its free aliases. Catalog outage uses a conservative list of previously observed anonymous models. No personal/paid API is called. Prioritization is heuristic, not a comparative benchmark. The user's key is never used in this pool. There is no paid fallback. Actual response model and attempt metadata accompany successful scientific outputs. The policy prioritizes JSON-capable text generation and verified availability; it is not a claim of benchmarked biomedical superiority.

Provider availability and a small anonymous JSON generation were verified on 2026-11-01. Live scientific generation remains subject to quotas and output/evidence validation. Free services' terms and privacy policies apply.

## Personal APIs

Select Gemini, OpenAI, Anthropic/Claude or OpenRouter, enter the exact model ID and an API key. The key goes only to that provider. Personal requests never fall back to another service. HTTP status errors distinguish quota, credentials, model access, credits and transient service failures. Personal calls have a 120-second response deadline per attempt. A 503 or an explicit schema rejection can trigger one more call within the same budget to the same model. Schema recovery requires server-side validation. Ambiguous network errors, incomplete outputs, quota, invalid credentials and timeouts are never automatically retried on paid routes. The optional two-stage workflow stops if the draft fails.

## Custom API / LiteLLM

Provide a public HTTPS OpenAI-compatible API base, exact model ID and optional key. An administrator must authorize the exact base URL in the comma-separated runtime variable `AI_CUSTOM_ENDPOINTS`, for example `https://inference.example.org/v1`. The app appends `/chat/completions`. Private addresses, URL credentials, query strings, nonstandard ports and redirects are rejected; arbitrary visitor-supplied destinations are not trusted. Only register gateways under your control with public network destinations.

This connects to an existing LiteLLM/vLLM/Ollama gateway; it does not deploy LiteLLM. A server only reachable inside the visitor's network needs a reachable gateway. `localhost` refers to the hosted server, not the visitor's machine.

Custom and personal models must support text Chat Completions with JSON output; Anthropic and Gemini use their native message formats. Model-specific parameters may require adapter extensions for models outside these contracts.

## Evidence and validation

Each abstract offers short QUOTE_ identifiers bound to its PMID. The server resolves a chosen identifier to its original passage and verifies the reading against the specified article and edge. Unknown or mismatched identifiers fail validation. All providers share the existing bibliographic gate, temporal cutoff, citation whitelist, per-arm citations, output schema, and translation checks. Duplicate presentations of the same first/last-arm abstracts were removed from prompts; the full assessed dossier is retained. Truncated, malformed and ungrounded outputs are rejected. Safe error codes and elapsed times are logged without prompts, keys, provider error bodies or custom endpoint URLs.

## Sources

- https://docs.lovable.dev/tips-tricks/self-hosting
- https://github.com/open-webui/open-webui
- https://github.com/langchain-ai/local-deep-researcher
- https://kilo.ai/docs/gateway/authentication
- https://ai.google.dev/gemini-api/docs/structured-output
- https://ai.google.dev/gemini-api/docs/deprecations
- https://platform.claude.com/docs/en/about-claude/model-deprecations

- https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started
- https://openrouter.ai/docs/guides/routing/routers/free-router
- https://platform.claude.com/docs/en/api/overview
- https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
- https://docs.litellm.ai/docs/proxy/client_setup/overview
- https://github.com/mnfst/awesome-free-llm-apis (discovery only; not a runtime dependency)

## Validation on 2026-12-04

Anonymous calls now use bounded SSE transport, with complete-output and JSON validation before display. Fragmented UTF-8, incomplete output, truncation, malformed events and quota responses are covered by tests. A live full-report attempt returned quota; scientific generation over this transport remains unverified. Streaming does not increase the provider allowance. Personal-provider calls retain their existing transport.

## Validation update

A complete live browser run recovered 11 usable abstracts for Alzheimer Disease → tau Proteins → WW Domains, but generation was blocked by independent OVHcloud model quotas and a rejected scientific response. The P0 graph-adaptive run returned 17 verified articles across six literature queries, including four PMC sources, with no validated proposal; it remained inconclusive. The system retains retrieval receipts and distinguishes quota, unavailable models and invalid scientific output. Subsequent regression tests exercise complete and provider-failed P0 flows with simulated adapters, and three/four-edge paths beyond the renderer cap. These are not a claim of live model reliability.

## Verificação de ponta a ponta

Em 31 de dezembro de 2026, uma execução com o corte de 2025 recuperou nove registros para Alzheimer Disease → tau Proteins → WW Domains. O gerador recebeu duas propostas válidas em execuções separadas, uma com `reflection/beam-contributor` pelo Kilo e outra com `gemma-4-26b-a4b` pela OVHcloud, ambas com nove referências e leituras dos dois braços. Também houve respostas 429, prazos excedidos e respostas recusadas pela validação. A prioridade dos modelos é heurística. A disponibilidade dos serviços e a qualidade científica não são garantidas.

O modo automático de uma etapa reserva 100 segundos para as tentativas de inferência gratuita, além da recuperação bibliográfica. Modelos escolhidos manualmente usam o orçamento de até 125 segundos do relatório e preservam o erro se nenhum modelo concluir. A seleção do Ollama é exclusiva. O processamento local não transfere a inferência para a nuvem. Os testes de regressão dos provedores pessoais e do Ollama usam respostas simuladas.
