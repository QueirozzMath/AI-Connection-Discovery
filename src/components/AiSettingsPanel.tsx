import { useState } from "react";
import { useAgentSession } from "./AgentSessionProvider";
import { useLanguage } from "./LanguageProvider";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import type { AiSettings } from "@/lib/ai-settings";

const providerModels: Record<AiSettings["provider"], { id: string; label: string }[]> = {
  openai: [
    { id: "gpt-5.2", label: "GPT-5.2" },
    { id: "gpt-5-mini", label: "GPT-5 mini" },
    { id: "gpt-4.1", label: "GPT-4.1" },
  ],
  gemini: [
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
  ],
  anthropic: [
    { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
    { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
  ],
  openrouter: [
    { id: "openai/gpt-5.2", label: "GPT-5.2" },
    { id: "openrouter/auto", label: "OpenRouter Auto" },
    { id: "openrouter/free", label: "OpenRouter Free" },
  ],
};
const keyLinks = {
  openai: "https://platform.openai.com/api-keys",
  gemini: "https://aistudio.google.com/apikey",
  anthropic: "https://console.anthropic.com/settings/keys",
  openrouter: "https://openrouter.ai/keys",
};
export function AiSettingsPanel({
  configuration,
}: {
  configuration?:
    | {
        freeProvider: string;
        customEndpoints: string[];
        freeModels?: { id: string; label: string }[];
      }
    | undefined;
}) {
  const { ai, setAi, apiKey, setApiKey } = useAgentSession();
  const en = useLanguage().language === "en";
  const tr = (pt: string, eng: string) => (en ? eng : pt);
  const [draft, setDraft] = useState("");
  const [manual, setManual] = useState(false);
  const change = (update: Partial<AiSettings>) => {
    if (
      update.provider !== undefined ||
      update.mode !== undefined ||
      update.baseUrl !== undefined
    ) {
      setApiKey("");
      setDraft("");
    }
    setAi({ ...ai, ...update });
  };
  const selectClass =
    "mt-1 min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";
  const models = providerModels[ai.provider];
  const readyReason =
    ai.mode === "personal" && ai.provider === "openai" && /^gpt-5(?:[.-]|$)/.test(ai.model);
  const freeModels = configuration?.freeModels ?? [
    { id: "kilo:prime-intellect/intellect-4:free", label: "Intellect 4 · Kilo AI" },
    { id: "kilo:kilo-auto/free", label: "Auto Free · Kilo AI" },
    { id: "ovhcloud:Meta-Llama-3_3-70B-Instruct", label: "Llama 3.3 70B · OVHcloud" },
  ];
  return (
    <section
      className="mt-4 rounded-lg border border-border bg-secondary/30 p-4 space-y-4"
      aria-label={tr("Configuração da IA", "AI settings")}
    >
      <h3 className="text-base font-semibold">
        {tr("Escolha a inteligência artificial", "Choose your AI")}
      </h3>
      <div
        className="grid gap-2 sm:grid-cols-3"
        role="group"
        aria-label={tr("Modo de acesso", "Access mode")}
      >
        {(["free", "personal", "custom"] as const).map((mode) => (
          <button
            type="button"
            key={mode}
            aria-pressed={ai.mode === mode}
            onClick={() => {
              setManual(false);
              change({
                mode,
                model: mode === "personal" ? models[0]!.id : "",
                baseUrl: "",
                reasoningEffort: undefined,
              });
            }}
            className={
              "rounded-lg border p-3 text-left transition-colors " +
              (ai.mode === mode
                ? "border-primary bg-primary/10"
                : "border-border hover:bg-secondary")
            }
          >
            <span className="block text-sm font-semibold">
              {mode === "free"
                ? tr("Gratuito", "Free")
                : mode === "personal"
                  ? tr("Minha IA", "My AI")
                  : tr("Avançado", "Advanced")}
            </span>
            <span className="block text-xs text-muted-foreground">
              {mode === "free"
                ? tr("Sem chave pessoal", "No personal key")
                : mode === "personal"
                  ? tr("OpenAI, Gemini, Claude…", "OpenAI, Gemini, Claude…")
                  : tr("LiteLLM / API própria", "LiteLLM / custom API")}
            </span>
          </button>
        ))}
      </div>
      {ai.mode === "free" ? (
        <>
          <label className="block text-sm font-medium">
            {tr("Modelo gratuito", "Free model")}
            <select
              className={selectClass}
              value={ai.freeModel ?? ""}
              onChange={(e) => change({ freeModel: e.target.value || undefined })}
            >
              <option value="">{tr("Automático · recomendado", "Automatic · recommended")}</option>
              {freeModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted-foreground">
            {tr(
              "A IA tenta o modelo escolhido primeiro. Se ele estiver indisponível ou atingir a cota, alterna entre Kilo AI, OVHcloud e OpenRouter (quando configurado). Nunca aciona modelos pagos. O provedor pode processar ou armazenar os dados enviados; não inclua informações confidenciais. O modelo utilizado aparece no resultado.",
              "The selected model is tried first. If unavailable or rate-limited, it switches between Kilo AI, OVHcloud and OpenRouter (when configured). No paid models are used. Providers may process or store submitted data; do not include confidential information. The serving model appears in the result.",
            )}{" "}
            <a
              className="text-primary underline"
              href="https://github.com/mnfst/awesome-free-llm-apis"
              target="_blank"
              rel="noreferrer"
            >
              {tr("Catálogo de APIs gratuitas", "Free API directory")}
            </a>
          </p>
        </>
      ) : (
        <>
          {ai.mode === "personal" ? (
            <>
              <label className="block text-sm font-medium">
                {tr("1. Escolha o provedor", "1. Choose provider")}
                <select
                  className={selectClass}
                  value={ai.provider}
                  onChange={(e) => {
                    const provider = e.target.value as AiSettings["provider"];
                    setManual(false);
                    change({
                      provider,
                      model: providerModels[provider][0]!.id,
                      reasoningEffort: undefined,
                    });
                  }}
                >
                  <option value="openai">OpenAI (ChatGPT)</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="openrouter">OpenRouter</option>
                </select>
              </label>
              <label className="block text-sm font-medium">
                {tr("2. Escolha o modelo", "2. Choose model")}
                <select
                  className={selectClass}
                  value={manual || !models.some((m) => m.id === ai.model) ? "other" : ai.model}
                  onChange={(e) => {
                    setManual(e.target.value === "other");
                    change({
                      model: e.target.value === "other" ? "" : e.target.value,
                      reasoningEffort: undefined,
                    });
                  }}
                >
                  {models.map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.label}
                    </option>
                  ))}
                  <option value="other">{tr("Outro modelo…", "Other model…")}</option>
                </select>
              </label>
              {(manual || !models.some((m) => m.id === ai.model)) && (
                <label className="block text-sm">
                  {tr("ID do modelo", "Model ID")}
                  <Input
                    value={ai.model}
                    maxLength={200}
                    onChange={(e) => change({ model: e.target.value })}
                  />
                </label>
              )}
              {readyReason && (
                <label className="block text-sm font-medium">
                  {tr("Esforço de raciocínio", "Reasoning effort")}
                  <select
                    className={selectClass}
                    value={ai.reasoningEffort ?? ""}
                    onChange={(e) =>
                      change({
                        reasoningEffort: (e.target.value ||
                          undefined) as AiSettings["reasoningEffort"],
                      })
                    }
                  >
                    <option value="">{tr("Padrão do modelo", "Model default")}</option>
                    {(ai.model.startsWith("gpt-5.2")
                      ? ["none", "low", "medium", "high", "xhigh"]
                      : ["low", "medium", "high"]
                    ).map((v) => (
                      <option key={v} value={v}>
                        {
                          (
                            {
                              none: tr("Nenhum", "None"),
                              low: tr("Baixo", "Low"),
                              medium: tr("Médio", "Medium"),
                              high: tr("Alto", "High"),
                              xhigh: tr("Muito alto", "Extra high"),
                            } as Record<string, string>
                          )[v]
                        }
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="rounded-md border border-border p-3 text-xs text-muted-foreground">
                {ai.provider === "openai" && (
                  <p className="mb-2">
                    {tr(
                      "A assinatura ChatGPT não é uma chave de API. A API tem faturamento separado. Para usar sua assinatura, abra o ChatGPT e selecione o modelo lá; a integração automática exige uma chave da plataforma.",
                      "A ChatGPT subscription is not an API key. API billing is separate. To use your subscription, open ChatGPT and select a model there; automated integration requires a platform key.",
                    )}
                  </p>
                )}
                <a
                  className="text-primary underline"
                  href={keyLinks[ai.provider]}
                  target="_blank"
                  rel="noreferrer"
                >
                  {tr("Criar ou obter minha chave", "Create or get my API key")}
                </a>
              </div>
            </>
          ) : (
            <>
              <label className="block text-sm font-medium">
                {tr("Endereço autorizado", "Authorized endpoint")}
                <select
                  className={selectClass}
                  value={ai.baseUrl}
                  onChange={(e) => change({ baseUrl: e.target.value })}
                >
                  <option value="">{tr("Selecione um endpoint", "Select an endpoint")}</option>
                  {configuration?.customEndpoints.map((url) => (
                    <option key={url}>{url}</option>
                  ))}
                </select>
              </label>
              {!configuration?.customEndpoints.length && (
                <p className="text-xs text-muted-foreground">
                  {tr(
                    "Nenhum endpoint autorizado pelo administrador.",
                    "No administrator-authorized endpoint.",
                  )}
                </p>
              )}
              <label className="block text-sm">
                {tr("ID do modelo", "Model ID")}
                <Input
                  value={ai.model}
                  maxLength={200}
                  onChange={(e) => change({ model: e.target.value })}
                />
              </label>
            </>
          )}
          <p className="text-xs text-muted-foreground">
            {tr(
              "Modelos e níveis de esforço dependem das permissões da sua conta. Pode haver cobrança. A chave permanece apenas na memória desta sessão e é enviada somente ao provedor escolhido.",
              "Models and effort levels depend on account access. Charges may apply. Your key stays in session memory and is sent only to the selected provider.",
            )}
          </p>
          {apiKey ? (
            <div className="flex items-center justify-between">
              <span role="status" className="text-sm">
                {tr("Chave disponível nesta sessão", "Key available in this session")}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setApiKey("");
                  setDraft("");
                }}
              >
                {tr("Remover chave", "Remove key")}
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setApiKey(draft.trim());
                setDraft("");
              }}
            >
              <label className="min-w-40 flex-1 text-sm font-medium">
                {tr("3. Cole sua chave de API", "3. Paste your API key")}
                <Input
                  type="password"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={4096}
                  className="mt-1 min-h-11"
                />
              </label>
              <Button type="submit" disabled={!draft.trim()}>
                {tr("Usar nesta sessão", "Use in this session")}
              </Button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
