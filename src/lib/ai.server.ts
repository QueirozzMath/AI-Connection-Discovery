import {
  AiSettingsSchema,
  type AiSettings,
  type AiAttempt,
  type AiProvenance,
} from "./ai-settings";
const OVH = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1";
const KILO = "https://ai-gateway.kilo.ai/api/v1";
const KILO_MODEL = "kilo-auto/free";
const KILO_STRUCTURED_MODEL = "prime-intellect/intellect-4:free";
const kiloEnabled = () => process.env["AI_DISABLE_KILO"] !== "1";
const OR = "https://openrouter.ai/api/v1";
const FREE_MODEL = "Meta-Llama-3_3-70B-Instruct";
const MAX_BODY = 1_000_000;
// OVHcloud anonymous limits are per IP and per model; OpenRouter free-tier
// and Kilo anonymous limits are provider-wide. Never retry a rate-limited scope before Retry-After.
const freeCooldowns = new Map<string, number>();
const FREE_ATTEMPTS = 6;
// A request rejected at the provider quota gate does not consume an inference
// attempt. Still cap all HTTP requests and honor each documented quota scope.
const FREE_REQUESTS = 12;
const unavailableModels = new Map<string, number>();
const FREE_BUDGET_MS = 170_000;
const FREE_PREFERENCE = [
  FREE_MODEL, "Qwen3.5-397B-A17B", "gpt-oss-120b", "DeepSeek-V4.1-Flash-1017",
  "Qwen3.6-27B", "qwen3.6-35b-a3b", "Mistral-Small-3.2-24B-Instruct-2506",
  "gemma-4-26b-a4b", "gpt-oss-20b",
];
let cachedCatalog: { expires: number; models: { id: string; label: string }[] } | undefined;
const quotaKey = (target: Target) =>
  ["openrouter", "kilo"].includes(target.provider) ? target.provider : target.provider + ":" + target.model;
function cooldown(target: Target, retryAfter?: string | null) {
  const parsed = retryAfter && /^\d+$/.test(retryAfter)
    ? Number(retryAfter)
    : retryAfter ? Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000) : 60;
  const seconds = Math.max(60, Number.isFinite(parsed) ? parsed : 60);
  const key = quotaKey(target);
  freeCooldowns.set(key, Math.max(freeCooldowns.get(key) ?? 0, Date.now() + seconds * 1000));
}
function available(target: Target) {
  const key = quotaKey(target);
  const until = Math.max(freeCooldowns.get(key) ?? 0, unavailableModels.get(target.provider + ":" + target.model) ?? 0);
  if (until > Date.now()) return false;
  freeCooldowns.delete(key);
  unavailableModels.delete(target.provider + ":" + target.model);
  return true;
}

class AiError extends Error {
  constructor(
    public code: string,
    message: string,
    public retryable = false,
  ) {
    super(message);
  }
}
function normalizeEndpoint(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AiError("endpoint", "Informe um endereço HTTPS válido para a API.");
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.port && url.port !== "443") ||
    !/^[a-z0-9.-]+$/.test(host) ||
    !host.includes(".") ||
    /^[\d.]+$/.test(host) ||
    /(^|\.)(localhost|local|internal|test|invalid)$/.test(host)
  )
    throw new AiError(
      "endpoint",
      "A API própria precisa usar um domínio HTTPS público, sem credenciais na URL.",
    );
  return url.href.replace(/\/+$/, "");
}
export function customEndpoints(): string[] {
  return (process.env["AI_CUSTOM_ENDPOINTS"] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((s) => {
      try {
        return [normalizeEndpoint(s)];
      } catch {
        return [];
      }
    });
}
export function validateCustomEndpoint(raw: string): string {
  const normalized = normalizeEndpoint(raw);
  if (!customEndpoints().includes(normalized))
    throw new AiError(
      "endpoint",
      "Este endereço ainda não foi autorizado pelo administrador da plataforma. Cadastre a URL em AI_CUSTOM_ENDPOINTS para usar seu servidor ou LiteLLM.",
    );
  return normalized;
}
export function aiConfiguration() {
  return {
    configured: true,
    freeAvailable: true,
    freeProvider: [kiloEnabled() ? "Kilo AI" : "", "OVHcloud", process.env["OPENROUTER_API_KEY"] ? "OpenRouter" : ""].filter(Boolean).join(" / "),
    freeModel: FREE_MODEL,
    openRouterConfigured: Boolean(process.env["OPENROUTER_API_KEY"]?.trim()),
    customEndpoints: customEndpoints(),
    model: FREE_MODEL,
  };
}
// Retrieve public model inventories on demand. No credential is sent to catalog endpoints.
export async function aiModelCatalog() {
  const base = aiConfiguration();
  if (cachedCatalog && cachedCatalog.expires > Date.now())
    return { ...base, freeModels: cachedCatalog.models };
  type Model = { id: string; label: string };
  const models: Model[] = [{ id: "ovhcloud:" + FREE_MODEL, label: "Llama 3.3 70B · OVHcloud" }];
  if (kiloEnabled()) {
    models.unshift({ id: "kilo:" + KILO_MODEL, label: "Auto Free · Kilo AI" }, { id: "kilo:" + KILO_STRUCTURED_MODEL, label: "Intellect 4 · Kilo AI" });
  }
  if (base.openRouterConfigured)
    models.push({ id: "openrouter:openrouter/free", label: "OpenRouter · free router" });
  const catalogs = await Promise.allSettled([
    fetch(OVH + "/models", { signal: AbortSignal.timeout(5000), redirect: "manual" }).then((r) =>
      r.ok ? r.json() : null,
    ),
    base.openRouterConfigured
      ? fetch(OR + "/models", { signal: AbortSignal.timeout(5000), redirect: "manual" }).then(
          (r) => (r.ok ? r.json() : null),
        )
      : Promise.resolve(null),
    kiloEnabled() ? fetch(KILO + "/models", { signal: AbortSignal.timeout(5000), redirect: "manual" }).then(r => r.ok ? r.json() : null) : Promise.resolve(null),
  ]);
  for (const [i, item] of catalogs.entries()) {
    if (item.status !== "fulfilled" || !item.value || !Array.isArray(item.value.data)) continue;
    for (const record of item.value.data) {
      if (typeof record?.id !== "string" || !/^[a-zA-Z0-9._:/-]{1,200}$/.test(record.id)) continue;
      if (
        i !== 0 &&
        (!record.id.endsWith(":free") ||
          Number(record.pricing?.prompt) !== 0 ||
          Number(record.pricing?.completion) !== 0)
      )
        continue;
      if (
        i === 0 &&
        /embed|whisper|image|tts|rerank|diffusion|guard|summari[sz]e|translate|bge-|speech|audio/i.test(
          record.id,
        )
      )
        continue;
      if (i === 2 && !record.supported_parameters?.includes("response_format")) continue;
      const id = (i === 0 ? "ovhcloud:" : i === 1 ? "openrouter:" : "kilo:") + record.id;
      if (!models.some((m) => m.id === id))
        models.push({ id, label: record.id + " · " + (i === 0 ? "OVHcloud" : i === 1 ? "OpenRouter" : "Kilo AI") });
    }
  }
  const freeModels = models.slice(0, 60);
  // Cache only successful inventories, not a transient failed lookup.
  if (catalogs.some(c => c.status === "fulfilled" && Array.isArray(c.value?.data)))
    cachedCatalog = { expires: Date.now() + 5 * 60_000, models: freeModels };
  return { ...base, freeModels };
}
type Target = {
  provider: string;
  model: string;
  url: string;
  key?: string | undefined;
  dialect: "chat" | "gemini" | "anthropic";
  free: boolean;
  reasoningEffort?: AiSettings["reasoningEffort"];
};
function freeTarget(id: string): Target | undefined {
  const [provider, ...rest] = id.split(":");
  const model = rest.join(":");
  if (!/^[a-zA-Z0-9._:/-]{1,200}$/.test(model)) return undefined;
  if (provider === "ovhcloud")
    return { provider, model, url: OVH + "/chat/completions", dialect: "chat", free: true };
  if (provider === "kilo" && kiloEnabled() && (model === "kilo-auto/free" || model.endsWith(":free")))
    return { provider, model, url: KILO + "/chat/completions", dialect: "chat", free: true };
  const key = process.env["OPENROUTER_API_KEY"]?.trim();
  if (provider === "openrouter" && key && (model === "openrouter/free" || model.endsWith(":free")))
    return { provider, model, key, url: OR + "/chat/completions", dialect: "chat", free: true };
  return undefined;
}
function rankFree(target: Target) {
  const rank = FREE_PREFERENCE.findIndex(model => model.toLowerCase() === target.model.toLowerCase());
  if (rank >= 0) return rank;
  if (target.provider === "kilo") return target.model === KILO_MODEL ? -2 : -1;
  if (target.provider === "openrouter") return 0;
  const size = Number(target.model.match(/(\d+(?:\.\d+)?)B(?:-|$)/i)?.[1] ?? 0);
  return 100 - Math.min(99, size / 10);
}
async function fallbackTargets(): Promise<Target[]> {
  const catalog = await aiModelCatalog();
  const list = [...catalog.freeModels];
  // A catalog outage must not disable anonymous fallback. These identifiers were
  // observed in the public catalog; retired entries fail safely and are skipped.
  if (!catalog.freeModels.some(m => m.id.startsWith("ovhcloud:") && m.id !== "ovhcloud:" + FREE_MODEL))
    for (const model of FREE_PREFERENCE.slice(1))
      if (!list.some(m => m.id === "ovhcloud:" + model))
        list.push({ id: "ovhcloud:" + model, label: model });
  return list.map(m => freeTarget(m.id)).filter((t): t is Target => Boolean(t))
    .sort((a, b) => rankFree(a) - rankFree(b) || a.model.localeCompare(b.model));
}
function providerFallbacks(): Target[] {
  return kiloEnabled() ? [freeTarget("kilo:" + KILO_MODEL)!] : [];
}
function targets(settings: AiSettings, key?: string): Target[] {
  if (settings.mode === "free") {
    // Personal credentials and model names are deliberately ignored in this mode.
    const routerKey = process.env["OPENROUTER_API_KEY"]?.trim();
    if (settings.freeModel) {
      const preferred = freeTarget(settings.freeModel);
      if (!preferred) throw new AiError("model", "Modelo gratuito não disponível nesta configuração.");
      return [preferred, ...(providerFallbacks().filter(t => t.provider !== preferred.provider))];
    }
    return [
      ...providerFallbacks(),
      ...(routerKey
        ? [
            {
              provider: "openrouter",
              model: "openrouter/free",
              url: `${OR}/chat/completions`,
              key: routerKey,
              dialect: "chat" as const,
              free: true,
            },
          ]
        : []),
      {
        provider: "ovhcloud",
        model: FREE_MODEL,
        url: `${OVH}/chat/completions`,
        dialect: "chat",
        free: true,
      },
    ];
  }
  const model = settings.model.trim();
  if (!model)
    throw new AiError("model", "Informe o identificador do modelo disponível na sua API.");
  if (settings.mode === "custom")
    return [
      {
        provider: "custom",
        model,
        url: `${validateCustomEndpoint(settings.baseUrl)}/chat/completions`,
        key,
        dialect: "chat",
        free: false,
      },
    ];
  if (!key?.trim())
    throw new AiError(
      "key",
      "Informe a chave da API escolhida. A chave fica somente nesta sessão.",
    );
  const providers = {
    gemini: {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      dialect: "gemini" as const,
    },
    openai: { url: "https://api.openai.com/v1/chat/completions", dialect: "chat" as const },
    anthropic: { url: "https://api.anthropic.com/v1/messages", dialect: "anthropic" as const },
    openrouter: { url: `${OR}/chat/completions`, dialect: "chat" as const },
  };
  return [
    {
      provider: settings.provider,
      model,
      key: key.trim(),
      free: false,
      ...providers[settings.provider],
      ...(settings.provider === "openai" && /^gpt-5(?:[.-]|$)/.test(model)
        ? { reasoningEffort: settings.reasoningEffort }
        : {}),
    },
  ];
}
function request(target: Target, system: string, prompt: string, schema?: Record<string, unknown>) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const messages = [
    { role: "system", content: system },
    { role: "user", content: prompt },
  ];
  let body: Record<string, unknown>;
  if (target.dialect === "gemini") {
    headers["x-goog-api-key"] = target.key!;
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: 8192 },
    };
  } else if (target.dialect === "anthropic") {
    headers["x-api-key"] = target.key!;
    headers["anthropic-version"] = "2023-06-01";
    body = {
      model: target.model,
      system,
      messages: [{ role: "user", content: prompt }],
      max_tokens: 8192,
    };
  } else {
    if (target.key) headers["Authorization"] = `Bearer ${target.key}`;
    body = {
      model: target.model,
      messages,
      stream: target.free && target.provider !== "kilo",
      ...((target.provider === "kilo" && target.model === KILO_MODEL) ? {} : { response_format: schema && target.provider !== "kilo"
        ? {
            type: "json_schema",
            json_schema: { name: "scientific_hypothesis", strict: true, schema },
          }
        : { type: "json_object" } }),
      ...(target.provider === "openai"
        ? { max_completion_tokens: target.reasoningEffort ? 24576 : 8192 }
        : { max_tokens: 8192 }),
      ...(target.reasoningEffort ? { reasoning_effort: target.reasoningEffort } : {}),
      ...(target.provider === "openrouter" && target.free
        ? { provider: { max_price: { prompt: 0, completion: 0 }, require_parameters: true } }
        : {}),
    };
  }
  return { headers, body: JSON.stringify(body) };
}
function httpError(status: number): AiError {
  if ([401, 403].includes(status))
    return new AiError(
      "credentials",
      "A API recusou a chave ou o acesso. Confira a chave, as permissões e a conta do provedor.",
    );
  if (status === 402)
    return new AiError(
      "credits",
      "O provedor informou falta de créditos. O modo gratuito não usa modelos pagos.",
    );
  if (status === 429)
    return new AiError(
      "quota",
      "O limite de uso do modelo foi atingido.",
      true,
    );
  if (status === 404)
    return new AiError(
      "model",
      "O modelo não está disponível nesta API. Confira o identificador do modelo.",
    );
  if (status === 400 || status === 422)
    return new AiError(
      "request",
      "A API não aceitou o modelo ou o formato JSON solicitado. Use um modelo compatível com Chat Completions e JSON.",
    );
  return new AiError(
    "unavailable",
    "O provedor está temporariamente indisponível. Tente novamente mais tarde.",
    status >= 500 || status === 408,
  );
}
async function readPayload(response: Response): Promise<any> {
  const reader = response.body?.getReader();
  if (!reader) throw new AiError("empty", "A API retornou uma resposta vazia.");
  const decoder = new TextDecoder();
  const streaming = response.headers.get("content-type")?.includes("text/event-stream");
  let text = "",
    bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY * (streaming ? 4 : 1)) {
        await reader.cancel();
        throw new AiError("size", "A resposta da API excedeu o limite de tamanho.");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    if (!streaming) return JSON.parse(text);
    let content = "",
      model: unknown,
      finish: unknown;
    for (const event of text.replace(/\r\n/g, "\n").split("\n\n")) {
      const data = event
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      if (data.trim() === "[DONE]") break;
      const chunk = JSON.parse(data);
      if (chunk.error) {
        throw httpError(Number(chunk.error.code) || 502);
      }
      if (chunk.model) model = chunk.model;
      const choice = chunk.choices?.[0];
      if (typeof choice?.delta?.content === "string") content += choice.delta.content;
      if (content.length > MAX_BODY)
        throw new AiError("size", "A resposta da API excedeu o limite de tamanho.");
      if (choice?.finish_reason) finish = choice.finish_reason;
    }
    return { model, choices: [{ message: { content }, finish_reason: finish }] };
  } catch (error) {
    if (
      error instanceof AiError ||
      (typeof error === "object" &&
        error !== null &&
        "name" in error &&
        ["AbortError", "TimeoutError"].includes(String(error.name)))
    )
      throw error;
    throw new AiError("format", "A API não retornou uma resposta JSON válida.");
  }
}
function extract(payload: any, target: Target) {
  let text: unknown, finish: string | undefined;
  if (target.dialect === "gemini") {
    const candidate = payload.candidates?.[0];
    finish = candidate?.finishReason;
    text = candidate?.content?.parts
      ?.filter((p: any) => !p.thought)
      .map((p: any) => p.text || "")
      .join("");
    if (finish !== "STOP")
      throw new AiError(
        "incomplete",
        "O modelo não concluiu a resposta. Tente novamente ou escolha outro modelo.",
      );
  } else if (target.dialect === "anthropic") {
    finish = payload.stop_reason;
    if (finish !== "end_turn")
      throw new AiError(
        "incomplete",
        "O Claude não concluiu a resposta. Tente novamente ou escolha outro modelo.",
      );
    text = payload.content
      ?.filter((p: any) => p.type === "text")
      .map((p: any) => p.text)
      .join("");
  } else {
    finish = payload.choices?.[0]?.finish_reason;
    if (finish !== "stop")
      throw new AiError(
        "incomplete",
        "O modelo não concluiu a resposta. Tente novamente ou escolha outro modelo.",
      );
    text = payload.choices?.[0]?.message?.content;
  }
  if (typeof text !== "string")
    throw new AiError("format", "O modelo não retornou conteúdo textual válido.");
  try {
    return JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "").trim());
  } catch {
    throw new AiError(
      "format",
      "O modelo não retornou JSON válido. Tente novamente ou escolha outro modelo.",
    );
  }
}
async function executeAiJson(
  system: string,
  prompt: string,
  raw?: AiSettings,
  apiKey?: string,
  schema?: Record<string, unknown>,
  validate?: (data: unknown) => unknown,
  budgetMs = FREE_BUDGET_MS,
): Promise<{ data: unknown; provenance: AiProvenance }> {
  const settings = AiSettingsSchema.parse(raw ?? {});
  const pool = targets(settings, apiKey);
  const free = settings.mode === "free";
  const deadline = Date.now() + budgetMs;
  const attempts: AiAttempt[] = [];
  const tried = new Set<string>();
  let expanded = false;
  let last: AiError = new AiError("unavailable", "Nenhum modelo disponível.");
  const maxRequests = free ? FREE_REQUESTS : 2;
  let inferenceAttempts = 0;
  let validationFailure: AiError | undefined;
  for (let i = 0; i < maxRequests && (!free || inferenceAttempts < FREE_ATTEMPTS) && Date.now() < deadline; i++) {
    let target: Target | undefined;
    if (free) {
      target = pool.find(t => available(t) && !tried.has(t.provider + ":" + t.model));
      if (!target && !expanded) {
        expanded = true;
        const alternatives = await fallbackTargets().catch(() => []);
        for (const t of alternatives)
          if (!pool.some(p => p.provider === t.provider && p.model === t.model)) pool.push(t);
        target = pool.find(t => available(t) && !tried.has(t.provider + ":" + t.model));
      }
      if (!target || Date.now() >= deadline) break;
      tried.add(target.provider + ":" + target.model);
    } else {
      target = pool[0]!;
    }
    const start = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), target.free ? Math.max(1, Math.min(65_000, Math.max(1, (budgetMs > 80_000 ? budgetMs * 0.52 : budgetMs * 0.60)), deadline - Date.now())) : Math.max(1, Math.min(120_000, deadline - Date.now())));
      let payload: any;
      try {
        const response = await fetch(target.url, {
          method: "POST",
          ...request(target, validationFailure ? system + "\nA resposta anterior falhou na validação. Revise cuidadosamente todos os campos, IDs, citações literais e requisitos de evidência. Retorne somente o JSON solicitado." : system, prompt, schema),
          signal: controller.signal,
          redirect: "manual",
        });
        // Workers supports manual/follow, not redirect:error. Never forward credentials.
        if (response.status >= 300 && response.status < 400) {
          await response.body?.cancel();
          throw new AiError(
            "redirect",
            "A API tentou redirecionar a solicitação. Use o endereço final do provedor.",
          );
        }
        if (!response.ok) {
          await response.body?.cancel();
          if (target.free && response.status === 429)
            cooldown(target, response.headers.get("retry-after"));
          throw httpError(response.status);
        }
        payload = await readPayload(response);
        // Some compatible APIs return JSON errors with HTTP 200.
        if (payload?.error) throw httpError(Number(payload.error.code ?? payload.error.status) || 502);
      } finally {
        clearTimeout(timer);
      }
      let data = extract(payload, target);
      if (validate) {
        try { data = validate(data); }
        catch (error) {
          throw new AiError("scientific_validation", error instanceof Error ? error.message : "Resposta científica inválida.");
        }
      }
      // OpenRouter and Kilo routers may report the actual serving model rather than their alias.
      const model =
        typeof payload.model === "string" && /^[\w.\/:\-]{1,200}$/.test(payload.model)
          ? payload.model
          : target.model;
      attempts.push({
        provider: target.provider,
        model,
        outcome: "ok",
        elapsedMs: Date.now() - start,
      });
      return {
        data,
        provenance: { provider: target.provider, model, mode: settings.mode, attempts },
      };
    } catch (error) {
      last =
        error instanceof AiError
          ? error
          : new AiError(
              typeof error === "object" &&
                error !== null &&
                "name" in error &&
                ["AbortError", "TimeoutError"].includes(String(error.name))
                ? "timeout"
                : "network",
              typeof error === "object" &&
                error !== null &&
                "name" in error &&
                ["AbortError", "TimeoutError"].includes(String(error.name))
                ? "O modelo excedeu o tempo de resposta. Sua conexão selecionada foi mantida; tente novamente ou escolha outro modelo."
                : "Não foi possível conectar ao provedor. Confira a disponibilidade da API e tente novamente.",
              true,
            );
      attempts.push({
        provider: target.provider,
        model: target.model,
        outcome: last.code,
        elapsedMs: Date.now() - start,
      });
      console.warn("ai_attempt", {
        provider: target.provider,
        model: target.provider === "custom" ? "custom" : target.model,
        code: last.code,
        elapsedMs: Date.now() - start,
      });
      if (target.free) {
        if (last.code !== "quota") inferenceAttempts++;
        if (last.code === "scientific_validation") validationFailure = last;
        // A catalog entry may have been retired or require authentication.
        // Avoid repeatedly calling it in each of the experimental stages.
        if (["model", "request", "credentials", "credits"].includes(last.code))
          unavailableModels.set(target.provider + ":" + target.model, Date.now() + 5 * 60_000);
        if (last.code === "quota" && available(target)) cooldown(target);
        // Switch only between documented independent scopes; a shared provider quota
        // blocks all its models. Keep the same evidence and never select a paid model.
        if (["credentials", "credits"].includes(last.code) && ["openrouter", "kilo"].includes(target.provider))
          cooldown(target);
        continue;
      }
      if (!last.retryable || last.code === "timeout" || last.code === "quota") break;
      if (i === 0) await new Promise((r) => setTimeout(r, 750 + Math.random() * 500));
    }
  }
  if (free) {
    const attempted = attempts.map(t => t.model + " (" + t.outcome + ")").join(", ");
    // Distinguish a per-request budget from exhaustion of every known quota.
    // Never suggest waiting for a blocked model when an alternative remains.
    if (!expanded) {
      const alternatives = await fallbackTargets().catch(() => []);
      for (const t of alternatives)
        if (!pool.some(p => p.provider === t.provider && p.model === t.model)) pool.push(t);
    }
    const remaining = pool.filter(t => available(t) && !tried.has(t.provider + ":" + t.model));
    const quotaTimes = pool.map(t => freeCooldowns.get(quotaKey(t)) ?? 0).filter(t => t > Date.now());
    const allCooling = pool.length > 0 && pool.every(t => !available(t));
    const wait = allCooling && quotaTimes.length ? Math.max(1, Math.ceil((Math.min(...quotaTimes) - Date.now()) / 1000)) : 0;
    const guidance = remaining.length
      ? "O orçamento de tentativas desta execução terminou; ainda há alternativas não testadas. "
      : wait
        ? "Aguarde " + (wait < 3600 ? wait + " segundos" : wait < 86400 ? Math.ceil(wait / 3600) + " horas" : Math.ceil(wait / 86400) + " dias") + " para a primeira cota informada pelo provedor. "
        : "Tente novamente mais tarde; alguns modelos podem estar indisponíveis. ";
    throw new Error("Nenhum modelo gratuito conseguiu concluir a resposta nesta solicitação. " +
      (validationFailure ? "Uma resposta foi rejeitada pela validação científica: " + validationFailure.message + " " : "") +
      (attempted ? last.message + " Tentativas: " + attempted + ". " : "") +
      guidance + "Nenhum modelo pago foi acionado. Sua seleção foi mantida.");
  }
  throw new Error(`${last.message} [${attempts.at(-1)?.provider ?? "api"}: ${last.code}]`);
}

export async function askAiJson(
  system: string,
  prompt: string,
  raw?: AiSettings,
  apiKey?: string,
  schema?: Record<string, unknown>,
  validate?: (data: unknown) => unknown,
  budgetMs = FREE_BUDGET_MS,
): Promise<{ data: unknown; provenance: AiProvenance }> {
  // Fetch and validate within the current request; never await cross-request I/O.
  return executeAiJson(system, prompt, raw, apiKey, schema, validate, budgetMs);
}
