# AI providers

The Agents page supports three modes across generation, later-literature verification and output translation. API keys and connection settings stay in React memory; only selected connections and validated outputs are persisted in sessionStorage. Provider changes remove the active credential.

## Free default

Without secrets, the server calls OVHcloud's anonymous OpenAI-compatible endpoint with `Meta-Llama-3_3-70B-Instruct`. Anonymous access is subject to the provider's shared per-IP, per-model quota (currently two requests/minute); this is not unlimited production capacity.

An optional server-side `OPENROUTER_API_KEY` enables `openrouter/free`, constrained to zero prompt/completion price, followed by OVHcloud on failure. Both automatic mode and manual free-model preference fall back to other catalogued free language models on quota, unavailable model, malformed response, or transient failure. At most six non-quota inference attempts and twelve total HTTP requests fit in one 170-second deadline (or a shorter stage-specific budget); HTTP 429 gates do not consume the inference allowance, but every request is bounded and each independent quota is respected; the same full evidence dossier is retained. Per-model OVHcloud cooldowns honor Retry-After; the OpenRouter shared free-tier cooldown covers all of its free aliases. Catalog outage uses a conservative list of previously observed anonymous models. No personal/paid API is called. Prioritization is heuristic, not a comparative benchmark. The user's key is never used in this pool. There is no paid fallback. Actual response model and attempt metadata accompany successful scientific outputs. The policy prioritizes JSON-capable text generation and verified availability; it is not a claim of benchmarked biomedical superiority.

Provider availability and a small anonymous JSON generation were verified on 2026-11-01. Live scientific generation remains subject to quotas and output/evidence validation. Free services' terms and privacy policies apply.

## Personal APIs

Select Gemini, OpenAI, Anthropic/Claude or OpenRouter, enter the exact model ID and an API key. The key goes only to that provider. Personal requests never fall back to another service. HTTP status errors distinguish quota, credentials, model access, credits and transient service failures. Personal calls have a 120-second response deadline; a quick transient network/5xx failure may be retried once, with the same context. Quota, invalid credentials and timeout do not trigger repeated paid requests.

## Custom API / LiteLLM

Provide a public HTTPS OpenAI-compatible API base, exact model ID and optional key. An administrator must authorize the exact base URL in the comma-separated runtime variable `AI_CUSTOM_ENDPOINTS`, for example `https://inference.example.org/v1`. The app appends `/chat/completions`. Private addresses, URL credentials, query strings, nonstandard ports and redirects are rejected; arbitrary visitor-supplied destinations are not trusted. Only register gateways under your control with public network destinations.

This connects to an existing LiteLLM/vLLM/Ollama gateway; it does not deploy LiteLLM. A server only reachable inside the visitor's network needs a reachable gateway. `localhost` refers to the hosted server, not the visitor's machine.

Custom and personal models must support text Chat Completions with JSON output; Anthropic and Gemini use their native message formats. Model-specific parameters may require adapter extensions for models outside these contracts.

## Evidence and validation

All providers share the existing bibliographic gate, temporal cutoff, citation whitelist, per-arm citations, output schema, and translation checks. Duplicate presentations of the same first/last-arm abstracts were removed from prompts; the full assessed dossier is retained. Truncated, malformed and ungrounded outputs are rejected. Safe error codes and elapsed times are logged without prompts, keys, provider error bodies or custom endpoint URLs.

## Sources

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
