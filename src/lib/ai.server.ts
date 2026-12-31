import {
  AiSettingsSchema,
  type AiSettings,
  type AiAttempt,
  type AiProvenance,
} from "./ai-settings";
const OVH = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1";
const KILO = "https://ai-gateway.kilo.ai/api/v1";
const KILO_MODEL = "kilo-auto/free";
const kiloEnabled = () => process.env["AI_DISABLE_KILO"] === "0";
const OR = "https://openrouter.ai/api/v1";
const OLLAMA = "http://127.0.0.1:11434";
const LOCAL_ID = "ollama:local";
// The browser can select one alias. Only the administrator can choose its model.
// Refuse both explicit and legacy Ollama cloud tags.
function localModel() {
  const name = process.env["AI_OLLAMA_MODEL"]?.trim();
  return name &&
    /^[\w.-]+(?:\/[\w.-]+)*(?::[\w.-]+)?$/.test(name) &&
    name.length <= 200 &&
    !/(?:^|[:/-])cloud(?:$|[:/-])/i.test(name)
    ? name
    : undefined;
}
const FREE_MODEL = "Meta-Llama-3_3-70B-Instruct";
const MAX_BODY = 1_000_000;
// OVHcloud anonymous limits are per IP and per model; OpenRouter free-tier
// account limits are provider-wide. Never retry a rate-limited scope before Retry-After.
const freeCooldowns = new Map<string, number>();
const FREE_ATTEMPTS = 6;
// A request rejected at the provider quota gate does not consume an inference
// attempt. Still cap all HTTP requests and honor each documented quota scope.
const FREE_REQUESTS = 12;
const unavailableModels = new Map<string, number>();
const FREE_BUDGET_MS = 170_000;
const FREE_PREFERENCE = [
  FREE_MODEL,
  "gemma-4-26b-a4b",
  "Mistral-Small-3.2-24B-Instruct-2506",
  "Qwen3.5-397B-A17B",
  "gpt-oss-120b",
  "DeepSeek-V4.1-Flash-1017",
  "Qwen3.6-27B",
  "qwen3.6-35b-a3b",
  "gpt-oss-20b",
];
let cachedCatalog: { expires: number; models: { id: string; label: string }[] } | undefined;
const quotaKey = (target: Target) =>
  ["openrouter", "kilo"].includes(target.provider)
    ? target.provider
    : target.provider + ":" + target.model;
function cooldown(target: Target, retryAfter?: string | null) {
  const parsed =
    retryAfter && /^\d+$/.test(retryAfter)
      ? Number(retryAfter)
      : retryAfter
        ? Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000)
        : 60;
  const seconds = Math.max(60, Number.isFinite(parsed) ? parsed : 60);
  const key = quotaKey(target);
  freeCooldowns.set(key, Math.max(freeCooldowns.get(key) ?? 0, Date.now() + seconds * 1000));
}
function available(target: Target) {
  const key = quotaKey(target);
  const until = Math.max(
    freeCooldowns.get(key) ?? 0,
    unavailableModels.get(target.provider + ":" + target.model) ?? 0,
  );
  if (until > Date.now()) return false;
  freeCooldowns.delete(key);
  unavailableModels.delete(target.provider + ":" + target.model);
  return true;
}

export class FreePoolError extends Error {
  constructor(
    message: string,
    public attempts: AiAttempt[],
  ) {
    super(message);
  }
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
    freeProvider: [
      kiloEnabled() ? "Kilo AI" : "",
      "OVHcloud",
      process.env["OPENROUTER_API_KEY"] ? "OpenRouter" : "",
    ]
      .filter(Boolean)
      .join(" / "),
    freeModel: FREE_MODEL,
    openRouterConfigured: Boolean(process.env["OPENROUTER_API_KEY"]?.trim()),
    customEndpoints: customEndpoints(),
    model: FREE_MODEL,
  };
}
// Retrieve public model inventories on demand. No credential is sent to catalog endpoints.
export async function aiModelCatalog() {
  const base = aiConfiguration();
  type Model = { id: string; label: string };
  const local = localModel();
  const withLocal = (models: Model[]) => ({
    ...base,
    freeModels: local ? [{ id: LOCAL_ID, label: "Ollama · " + local }, ...models] : models,
  });
  if (cachedCatalog && cachedCatalog.expires > Date.now()) return withLocal(cachedCatalog.models);
  const models: Model[] = [{ id: "ovhcloud:" + FREE_MODEL, label: "Llama 3.3 70B · OVHcloud" }];
  if (kiloEnabled()) {
    models.unshift(
      { id: "kilo:" + KILO_MODEL, label: "Auto Free · Kilo AI" },
      { id: "kilo:prime-intellect/intellect-4:free", label: "Intellect 4 · Kilo AI" },
    );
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
    kiloEnabled()
      ? fetch(KILO + "/models", { signal: AbortSignal.timeout(5000), redirect: "manual" }).then(
          (r) => (r.ok ? r.json() : null),
        )
      : Promise.resolve(null),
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
        models.push({
          id,
          label: record.id + " · " + (i === 0 ? "OVHcloud" : i === 1 ? "OpenRouter" : "Kilo AI"),
        });
    }
  }
  const freeModels = models.slice(0, 60);
  // Cache only successful inventories, not a transient failed lookup.
  if (catalogs.some((c) => c.status === "fulfilled" && Array.isArray(c.value?.data)))
    cachedCatalog = { expires: Date.now() + 5 * 60_000, models: freeModels };
  return withLocal(freeModels);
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
  if (provider === "kilo" && kiloEnabled() && (model === KILO_MODEL || model.endsWith(":free")))
    return { provider, model, url: KILO + "/chat/completions", dialect: "chat", free: true };
  if (provider === "ovhcloud")
    return { provider, model, url: OVH + "/chat/completions", dialect: "chat", free: true };
  const key = process.env["OPENROUTER_API_KEY"]?.trim();
  if (provider === "openrouter" && key && (model === "openrouter/free" || model.endsWith(":free")))
    return { provider, model, key, url: OR + "/chat/completions", dialect: "chat", free: true };
  return undefined;
}
function rankFree(target: Target) {
  const rank = FREE_PREFERENCE.findIndex(
    (model) => model.toLowerCase() === target.model.toLowerCase(),
  );
  if (rank >= 0) return rank;
  if (target.provider === "kilo") return target.model === KILO_MODEL ? -2 : 15;
  if (target.provider === "openrouter") return 0;
  const size = Number(target.model.match(/(\d+(?:\.\d+)?)B(?:-|$)/i)?.[1] ?? 0);
  return 100 - Math.min(99, size / 10);
}
async function fallbackTargets(): Promise<Target[]> {
  const catalog = await aiModelCatalog();
  const list = [...catalog.freeModels];
  // A catalog outage must not disable anonymous fallback. These identifiers were
  // observed in the public catalog; retired entries fail safely and are skipped.
  if (
    !catalog.freeModels.some(
      (m) => m.id.startsWith("ovhcloud:") && m.id !== "ovhcloud:" + FREE_MODEL,
    )
  )
    for (const model of FREE_PREFERENCE.slice(1))
      if (!list.some((m) => m.id === "ovhcloud:" + model))
        list.push({ id: "ovhcloud:" + model, label: model });
  return list
    .map((m) => freeTarget(m.id))
    .filter((t): t is Target => Boolean(t))
    .sort((a, b) => rankFree(a) - rankFree(b) || a.model.localeCompare(b.model));
}
function targets(settings: AiSettings, key?: string): Target[] {
  if (settings.mode === "free") {
    // Personal credentials and model names are deliberately ignored in this mode.
    const routerKey = process.env["OPENROUTER_API_KEY"]?.trim();
    if (settings.freeModel === LOCAL_ID) {
      const model = localModel();
      if (!model)
        throw new AiError("model", "Configure AI_OLLAMA_MODEL com um modelo local do servidor.");
      // Never return this target from freeTarget(): automatic routing must
      // neither reach the local runtime nor forward a local dossier to the pool.
      return [
        {
          provider: "ollama",
          model,
          url: OLLAMA + "/v1/chat/completions",
          dialect: "chat",
          free: false,
        },
      ];
    }
    const kilo = freeTarget("kilo:" + KILO_MODEL);
    if (settings.freeModel) {
      const preferred = freeTarget(settings.freeModel);
      if (!preferred)
        throw new AiError("model", "Modelo gratuito não disponível nesta configuração.");
      return kilo && preferred.provider !== "kilo" ? [preferred, kilo] : [preferred];
    }
    return [
      ...(kilo ? [kilo] : []),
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
// The constrained-decoding subsets differ. Keep all scientific checks on the
// server, even when a provider cannot enforce length or range in its grammar.
function portableSchema(schema: Record<string, unknown>, claude: boolean) {
  return JSON.parse(
    JSON.stringify(schema, (key, value) => {
      if (["minLength", "maxLength", "pattern"].includes(key)) return undefined;
      if (claude && ["minimum", "maximum", "maxItems"].includes(key)) return undefined;
      return value;
    }),
  );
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
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 8192,
        ...(schema ? { responseJsonSchema: portableSchema(schema, false) } : {}),
      },
    };
  } else if (target.dialect === "anthropic") {
    headers["x-api-key"] = target.key!;
    headers["anthropic-version"] = "2023-06-01";
    body = {
      model: target.model,
      system,
      messages: [{ role: "user", content: prompt }],
      ...(schema
        ? {
            output_config: {
              format: { type: "json_schema", schema: portableSchema(schema, true) },
            },
          }
        : {}),
      max_tokens: 8192,
    };
  } else {
    if (target.key) headers["Authorization"] = `Bearer ${target.key}`;
    body = {
      model: target.model,
      messages,
      stream: target.free && target.provider !== "kilo",
      response_format:
        target.provider === "kilo" && target.model === KILO_MODEL
          ? undefined
          : schema && target.provider !== "kilo"
            ? {
                type: "json_schema",
                json_schema: { name: "scientific_hypothesis", strict: true, schema },
              }
            : { type: "json_object" },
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
  if (status === 408 || status === 504)
    return new AiError(
      "timeout",
      "O provedor excedeu o tempo de resposta. Verifique a solicitação antes de tentar novamente.",
    );
  if (status === 413)
    return new AiError(
      "context",
      "O dossiê excede o limite da API. Escolha um modelo com maior janela de contexto.",
    );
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
  if (status === 429) return new AiError("quota", "O limite de uso do modelo foi atingido.", true);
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
    status === 503,
  );
}
// Keep provider details private. Inspect only bounded JSON on request rejection,
// never surface a body that might echo keys or evidence.
async function rejection(response: Response): Promise<AiError> {
  const status = response.status;
  if (![400, 404, 422, 429].includes(status)) {
    await response.body?.cancel();
    return httpError(status);
  }
  const payload = await readPayload(response, 16_384).catch(() => null);
  const error = payload?.error;
  const code = error?.code ?? error?.type;
  if (code === "insufficient_quota" || code === "billing_hard_limit_reached") return httpError(402);
  if (status === 429) return httpError(status);
  if (code === "context_length_exceeded") return httpError(413);
  if (code === "model_not_found") return httpError(404);
  const message = String(error?.message ?? payload?.message ?? "");
  if (status === 404 && /no endpoints found that support the requested parameters/i.test(message))
    return new AiError("schema", "Nenhum provedor do modelo aceita o formato solicitado.");
  if (code === "API_KEY_INVALID" || error?.details?.[0]?.reason === "API_KEY_INVALID")
    return httpError(401);
  if (
    /response[_ ]?format|json[_ ]?schema|output_config|structured outputs?/i.test(
      String(error?.param ?? "") + " " + message,
    ) &&
    /unsupported|not support|invalid schema|unknown (field|parameter|name)|not permitted|not allowed/i.test(
      String(code ?? "") + " " + message,
    )
  )
    return new AiError("schema", "O modelo não aceita o esquema JSON solicitado.");
  return httpError(status);
}

type ProviderPayload = {
  model?: unknown;
  modelVersion?: unknown;
  choices?: {
    message?: { content?: unknown; refusal?: unknown };
    finish_reason?: string | undefined;
  }[];
  candidates?: {
    finishReason?: string;
    content?: { parts?: { thought?: boolean; text?: string }[] };
  }[];
  content?: { type?: string; text?: string }[];
  stop_reason?: string;
  error?: {
    code?: string | number;
    status?: string | number;
    type?: string;
    message?: string;
    param?: string;
    details?: { reason?: string }[];
  };
  message?: string;
  details?: { format?: string };
  remote_host?: string;
  remote_model?: string;
};

function embeddedError(code: unknown) {
  // A response body or partial stream can mean that inference already began.
  const failure = httpError(Number(code) || 502);
  failure.retryable = false;
  return failure;
}

async function readPayload(response: Response, limit = MAX_BODY): Promise<ProviderPayload> {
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
      if (bytes > limit * (streaming ? 4 : 1)) {
        await reader.cancel();
        throw new AiError("size", "A resposta da API excedeu o limite de tamanho.");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    if (!streaming) {
      const payload = JSON.parse(text);
      if (!payload || typeof payload !== "object" || Array.isArray(payload))
        throw new AiError("format", "A API não retornou um objeto JSON válido.");
      return payload;
    }
    let content = "",
      model: unknown,
      finish: string | undefined;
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
        throw embeddedError(chunk.error.code ?? chunk.error.status);
      }
      if (chunk.model) model = chunk.model;
      const choice = chunk.choices?.[0];
      if (choice?.delta?.refusal)
        throw new AiError(
          "refusal",
          "O modelo recusou a solicitação. Nenhum resultado foi aceito.",
        );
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
async function checkLocalModel(model: string, signal: AbortSignal) {
  // Check metadata before sending any evidence. An innocuous local alias
  // may still point to a remote Ollama model.
  const response = await fetch(OLLAMA + "/api/show", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
    redirect: "manual",
    signal,
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new AiError(
      "model",
      "O Ollama não confirmou o modelo local. Confira a instalação no servidor.",
    );
  }
  const info = await readPayload(response);
  if (!info?.details?.format || info.remote_host || info.remote_model)
    throw new AiError("model", "Ollama requer um modelo instalado localmente, sem acesso à nuvem.");
}
function extract(payload: ProviderPayload, target: Target) {
  let text: unknown, finish: string | undefined;
  if (target.dialect === "gemini") {
    const candidate = payload.candidates?.[0];
    finish = candidate?.finishReason;
    text = candidate?.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text || "")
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
      ?.filter((p) => p.type === "text")
      .map((p) => p.text)
      .join("");
  } else {
    finish = payload.choices?.[0]?.finish_reason;
    if (payload.choices?.[0]?.message?.refusal || finish === "content_filter")
      throw new AiError("refusal", "O modelo recusou a solicitação. Nenhum resultado foi aceito.");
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
  const local = pool[0]?.provider === "ollama";
  const free = settings.mode === "free" && !local;
  const deadline = Date.now() + budgetMs;
  const attempts: AiAttempt[] = [];
  const tried = new Set<string>();
  let expanded = false;
  let last: AiError = new AiError("unavailable", "Nenhum modelo disponível.");
  const maxRequests = free ? FREE_REQUESTS : local ? 1 : 2;
  let retryWithoutSchema: Target | undefined;
  let inferenceAttempts = 0;
  let validationFailure: AiError | undefined;
  for (
    let i = 0;
    i < maxRequests && (!free || inferenceAttempts < FREE_ATTEMPTS) && Date.now() < deadline;
    i++
  ) {
    const withoutSchema = Boolean(retryWithoutSchema);
    let target: Target | undefined = retryWithoutSchema;
    retryWithoutSchema = undefined;
    if (!target && free) {
      target = pool.find((t) => available(t) && !tried.has(t.provider + ":" + t.model));
      if (!target && !expanded) {
        expanded = true;
        const alternatives = await fallbackTargets().catch(() => []);
        for (const t of alternatives)
          if (!pool.some((p) => p.provider === t.provider && p.model === t.model)) pool.push(t);
        target = pool.find((t) => available(t) && !tried.has(t.provider + ":" + t.model));
      }
      if (!target || Date.now() >= deadline) break;
      tried.add(target.provider + ":" + target.model);
    } else if (!target) {
      target = pool[0]!;
    }
    const start = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        target.free
          ? Math.max(
              1,
              Math.min(
                65_000,
                Math.max(1, budgetMs > 80_000 ? budgetMs * 0.52 : budgetMs * 0.6),
                deadline - Date.now(),
              ),
            )
          : Math.max(1, Math.min(120_000, deadline - Date.now())),
      );
      let payload: ProviderPayload;
      try {
        if (local) await checkLocalModel(target.model, controller.signal);
        const response = await fetch(target.url, {
          method: "POST",
          ...request(
            target,
            validationFailure
              ? system +
                  "\nDouble-check all fields, PMID identifiers and verbatim quotations against each edge before returning JSON."
              : system,
            prompt,
            withoutSchema ? undefined : schema,
          ),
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
          if (target.free && response.status === 429)
            cooldown(target, response.headers.get("retry-after"));
          throw await rejection(response);
        }
        payload = await readPayload(response);
        // Some compatible APIs return JSON errors with HTTP 200.
        if (payload.error) throw embeddedError(payload.error.code ?? payload.error.status);
      } finally {
        clearTimeout(timer);
      }
      let data = extract(payload, target);
      if (validate) {
        try {
          data = validate(data);
        } catch (error) {
          throw new AiError(
            "scientific_validation",
            error instanceof Error ? error.message : "Resposta científica inválida.",
          );
        }
      }
      // OpenRouter's router reports the actual serving model, rather than its routing alias.
      const reported = target.dialect === "gemini" ? payload.modelVersion : payload.model;
      const model =
        typeof reported === "string" && /^[\w./:-]{1,200}$/.test(reported)
          ? reported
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
      if (last.code === "refusal") throw last;
      // Retry only an explicit pre-inference schema rejection. Require a local
      // validator, preserve the target and dossier, and charge the HTTP budget.
      if (
        last.code === "schema" &&
        schema &&
        validate &&
        !withoutSchema &&
        !local &&
        target.provider !== "kilo" &&
        (!free || available(target))
      ) {
        retryWithoutSchema = target;
        continue;
      }
      if (target.free) {
        if (last.code !== "quota") inferenceAttempts++;
        if (last.code === "scientific_validation") validationFailure = last;
        // A catalog entry may have been retired or require authentication.
        // Avoid repeatedly calling it in each of the experimental stages.
        if (["model", "request", "credentials", "credits"].includes(last.code))
          unavailableModels.set(target.provider + ":" + target.model, Date.now() + 5 * 60_000);
        if (last.code === "quota" && available(target)) cooldown(target);
        // Switch only between documented independent scopes; a shared OpenRouter quota
        // blocks all its models. Keep the same evidence and never select a paid model.
        if (
          ["credentials", "credits"].includes(last.code) &&
          ["openrouter", "kilo"].includes(target.provider)
        )
          cooldown(target);
        continue;
      }
      if (local || !last.retryable || last.code === "timeout" || last.code === "quota") break;
      if (i === 0) await new Promise((r) => setTimeout(r, 750 + Math.random() * 500));
    }
  }
  if (free) {
    const attempted = attempts.map((t) => t.model + " (" + t.outcome + ")").join(", ");
    // Distinguish a per-request budget from exhaustion of every known quota.
    // Never suggest waiting for a blocked model when an alternative remains.
    if (!expanded) {
      const alternatives = await fallbackTargets().catch(() => []);
      for (const t of alternatives)
        if (!pool.some((p) => p.provider === t.provider && p.model === t.model)) pool.push(t);
    }
    const remaining = pool.filter((t) => available(t) && !tried.has(t.provider + ":" + t.model));
    const quotaTimes = pool
      .map((t) => freeCooldowns.get(quotaKey(t)) ?? 0)
      .filter((t) => t > Date.now());
    const allCooling = pool.length > 0 && pool.every((t) => !available(t));
    const wait =
      allCooling && quotaTimes.length
        ? Math.max(1, Math.ceil((Math.min(...quotaTimes) - Date.now()) / 1000))
        : 0;
    const guidance = remaining.length
      ? "O orçamento de tentativas desta execução terminou; ainda há alternativas não testadas. "
      : wait
        ? "Aguarde " +
          (wait < 3600
            ? wait + " segundos"
            : wait < 86400
              ? Math.ceil(wait / 3600) + " horas"
              : Math.ceil(wait / 86400) + " dias") +
          " para a primeira cota informada pelo provedor. "
        : "Tente novamente mais tarde; alguns modelos podem estar indisponíveis. ";
    throw new FreePoolError(
      "Nenhum modelo gratuito conseguiu concluir a resposta nesta solicitação. " +
        (validationFailure
          ? "Uma resposta foi rejeitada pela validação científica: " +
            validationFailure.message +
            " "
          : "") +
        (attempted ? last.message + " Tentativas: " + attempted + ". " : "") +
        guidance +
        "Nenhum modelo pago foi acionado. Sua seleção foi mantida.",
      attempts,
    );
  }
  if (local && last.code === "network")
    throw new Error(
      "Não foi possível acessar o Ollama no servidor da aplicação. Confira o serviço em 127.0.0.1:11434.",
    );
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
