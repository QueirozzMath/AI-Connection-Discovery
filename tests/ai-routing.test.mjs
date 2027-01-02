import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url);
const settings = require("../src/lib/ai-settings.ts");
function load(fetcher, env = {}) {
  const m = { exports: {} };
  const logs = [];
  const js = ts.transpileModule(
    readFileSync(new URL("../src/lib/ai.server.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  vm.runInNewContext(js, {
    exports: m.exports,
    module: m,
    require: (id) => (id === "./ai-settings" ? settings : require(id)),
    process: { env: { AI_DISABLE_KILO: "1", ...env } },
    fetch: fetcher,
    URL,
    Response,
    TextDecoder,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    console: { warn: (...v) => logs.push(v) },
  });
  return { ...m.exports, logs };
}
const chat = (model = "actual-model", text = '{"ok":true}', finish = "stop") =>
  Response.json({ model, choices: [{ finish_reason: finish, message: { content: text } }] });
const personal = (provider) => ({
  mode: "personal",
  provider,
  model: "selected-model",
  baseUrl: "",
});
test("anonymous default works without credentials and ignores personal settings", async () => {
  const app = load(async (url, init) => {
    assert.match(url, /ovh/);
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(init.redirect, "manual");
    assert.equal(JSON.parse(init.body).model, "Meta-Llama-3_3-70B-Instruct");
    return chat();
  });
  const r = await app.askAiJson(
    "instructions",
    "full dossier",
    { ...personal("openai"), mode: "free" },
    "personal-secret",
  );
  assert.equal(r.data.ok, true);
  assert.equal(r.provenance.provider, "ovhcloud");
  assert.equal(r.provenance.model, "actual-model");
});
test("free router enforces zero price and fallback never leaks platform or personal credentials", async () => {
  const seen = [];
  const app = load(
    async (url, init) => {
      seen.push({ url, init });
      if (seen.length === 1) {
        const b = JSON.parse(init.body);
        assert.equal(b.model, "openrouter/free");
        assert.equal(b.provider.max_price.prompt, 0);
        assert.equal(b.provider.max_price.completion, 0);
        return new Response("secret provider error", { status: 503 });
      }
      assert.equal(init.headers.Authorization, undefined);
      return chat();
    },
    { OPENROUTER_API_KEY: "platform-secret" },
  );
  const r = await app.askAiJson("S", "unchanged dossier", undefined, "personal-secret");
  assert.equal(seen.length, 2);
  assert.equal(
    JSON.parse(seen[0].init.body).messages[1].content,
    JSON.parse(seen[1].init.body).messages[1].content,
  );
  assert.equal(r.provenance.attempts.length, 2);
  assert.ok(!JSON.stringify(app.logs).includes("secret"));
});
for (const provider of ["openai", "openrouter", "anthropic", "gemini"])
  test(`${provider}: correct protocol, key isolation and actual provenance`, async () => {
    let calls = 0;
    const app = load(
      async (url, init) => {
        calls++;
        const b = JSON.parse(init.body);
        assert.equal(init.redirect, "manual");
        if (provider === "gemini") {
          assert.match(url, /generativelanguage/);
          assert.equal(init.headers["x-goog-api-key"], "visitor-secret");
          assert.equal(b.contents[0].parts[0].text, "evidence");
          return Response.json({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [{ thought: true, text: "hidden reasoning" }, { text: '{"ok":true}' }],
                },
              },
            ],
          });
        }
        if (provider === "anthropic") {
          assert.match(url, /api.anthropic.com/);
          assert.equal(init.headers["x-api-key"], "visitor-secret");
          assert.equal(b.system, "S");
          return Response.json({
            model: "claude-actual",
            stop_reason: "end_turn",
            content: [{ type: "text", text: '{"ok":true}' }],
          });
        }
        assert.equal(init.headers.Authorization, "Bearer visitor-secret");
        assert.equal(b.model, "selected-model");
        if (provider === "openai") assert.equal(b.max_completion_tokens, 8192);
        return chat();
      },
      { OPENROUTER_API_KEY: "platform-secret" },
    );
    const r = await app.askAiJson("S", "evidence", personal(provider), "visitor-secret");
    assert.equal(r.data.ok, true);
    assert.equal(r.provenance.provider, provider);
    assert.equal(calls, 1);
  });
test("personal provider errors never trigger a free fallback or disclose response bodies", async () => {
  let calls = 0;
  const app = load(
    async () => {
      calls++;
      return new Response("visitor-secret", { status: 401 });
    },
    { OPENROUTER_API_KEY: "platform-secret" },
  );
  await assert.rejects(app.askAiJson("S", "P", personal("gemini"), "visitor-secret"), /recusou/);
  assert.equal(calls, 1);
  assert.ok(!JSON.stringify(app.logs).includes("secret"));
});
for (const [status, message] of [
  [429, /limite/],
  [402, /créditos/],
  [404, /modelo/],
  [400, /formato JSON/],
])
  test(`actionable HTTP ${status}, no unnecessary retries`, async () => {
    let calls = 0;
    const app = load(async () => {
      calls++;
      return new Response("unsafe body", { status });
    });
    await assert.rejects(app.askAiJson("S", "P", personal("openrouter"), "key"), message);
    assert.equal(calls, 1);
  });
test("transient personal failure retries same provider with identical dossier", async () => {
  const calls = [];
  const app = load(async (url, init) => {
    calls.push([url, init.body]);
    return calls.length === 1 ? new Response("", { status: 503 }) : chat();
  });
  const r = await app.askAiJson("S", "complete evidence", personal("openrouter"), "key");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(r.provenance.attempts.length, 2);
});
test("timeout is distinguished from network failure and not retried for personal APIs", async () => {
  let calls = 0;
  const app = load(async () => {
    calls++;
    const e = new Error("secret transport detail");
    e.name = "AbortError";
    throw e;
  });
  await assert.rejects(app.askAiJson("S", "P", personal("gemini"), "key"), /tempo de resposta/);
  assert.equal(calls, 1);
  const net = load(async () => {
    throw new Error("secret transport detail");
  });
  await assert.rejects(net.askAiJson("S", "P"), /conectar ao provedor/);
});
for (const [text, finish] of [
  ["not JSON", "stop"],
  ['{"ok":true}', "length"],
  ['{"ok":true}', "content_filter"],
])
  test(`rejects malformed or incomplete completion ${finish}/${text}`, async () => {
    const app = load(async () => chat("model", text, finish));
    await assert.rejects(app.askAiJson("S", "P", personal("openai"), "key"));
  });
test("custom endpoints require exact owner allowlist, HTTPS and no redirect or credential URL", async () => {
  let calls = 0;
  const app = load(
    async (url, init) => {
      calls++;
      assert.equal(url, "https://inference.example.org/v1/chat/completions");
      assert.equal(init.headers.Authorization, undefined);
      return chat("institution-model");
    },
    { AI_CUSTOM_ENDPOINTS: "https://inference.example.org/v1" },
  );
  for (const baseUrl of [
    "http://localhost:4000/v1",
    "https://127.0.0.1/v1",
    "https://[::1]/v1",
    "https://169.254.169.254/v1",
    "https://evil.example.org/v1",
    "https://key@inference.example.org/v1",
    "https://inference.example.org/v1?redirect=x",
    "https://inference.example.org/v1/other",
  ]) {
    await assert.rejects(
      app.askAiJson("S", "P", { ...personal("openai"), mode: "custom", baseUrl }),
    );
  }
  assert.equal(calls, 0);
  const result = await app.askAiJson("S", "P", {
    ...personal("openai"),
    mode: "custom",
    baseUrl: "https://inference.example.org/v1/",
  });
  assert.equal(result.provenance.model, "institution-model");
  assert.equal(calls, 1);
});
test("configuration never exposes server secrets", () => {
  const app = load(() => {}, { OPENROUTER_API_KEY: "private-server-secret" });
  assert.ok(!JSON.stringify(app.aiConfiguration()).includes("secret"));
});

for (const status of [301, 302, 303, 307, 308])
  test(`redirect ${status} is rejected without a second request or forwarding credentials`, async () => {
    let calls = 0;
    const app = load(async (_url, init) => {
      calls++;
      if (!["manual", "follow"].includes(init.redirect))
        throw new TypeError("Invalid redirect value");
      assert.equal(init.redirect, "manual");
      return new Response(null, { status, headers: { Location: "https://untrusted.example.org" } });
    });
    await assert.rejects(
      app.askAiJson("S", "P", personal("openai"), "visitor-secret"),
      /redirecionar/,
    );
    assert.equal(calls, 1);
    assert.ok(!JSON.stringify(app.logs).includes("visitor-secret"));
  });

test("concurrent identical free requests use independent request-local inference without personal keys", async () => {
  let calls = 0,
    release;
  const wait = new Promise((r) => (release = r));
  const app = load(async (_url, init) => {
    calls++;
    assert.equal(init.headers.Authorization, undefined);
    await wait;
    return chat();
  });
  const a = app.askAiJson("S", "same dossier", undefined, "ignored");
  const b = app.askAiJson("S", "same dossier");
  release();
  await Promise.all([a, b]);
  assert.equal(calls, 2);
});
const catalog = (...names) => Response.json({data:names.map(id=>({id}))});
test("free transient network failure switches to another model with unchanged evidence", async () => {
  const bodies = [];
  const app = load(async (_url, init) => {
    if (init.method !== "POST") return catalog("Meta-Llama-3_3-70B-Instruct", "gpt-oss-120b");
    bodies.push(JSON.parse(init.body));
    if (bodies.length === 1) throw new TypeError("fetch failed");
    return chat("gpt-oss-120b");
  });
  const r = await app.askAiJson("S", "full dossier");
  assert.equal(bodies.length, 2);
  assert.notEqual(bodies[0].model, bodies[1].model);
  assert.deepEqual(bodies[0].messages, bodies[1].messages);
  assert.equal(r.provenance.attempts[0].outcome, "network");
});
test("429 skips only rate-limited OVH model, preserves others and respects Retry-After", async () => {
  const models = [], llama = "Meta-Llama-3_3-70B-Instruct";
  const app = load(async (_url, init) => {
    if (init.method !== "POST") return catalog(llama,"gpt-oss-120b","Qwen3.5-397B-A17B");
    const model = JSON.parse(init.body).model;
    models.push(model);
    assert.equal(init.headers.Authorization,undefined);
    return model === llama
      ? new Response("", { status: 429, headers: { "Retry-After": "120" } })
      : chat(model);
  });
  const one = await app.askAiJson("S", "first");
  assert.equal(one.provenance.attempts[0].outcome,"quota");
  assert.equal(one.provenance.model,"Qwen3.5-397B-A17B");
  await app.askAiJson("S", "second");
  assert.deepEqual(models,[llama,"Qwen3.5-397B-A17B","Qwen3.5-397B-A17B"]);
});
test("manual preferred free model switches when limited, preserves paid key isolation", async () => {
  const models=[];
  const app=load(async (_url,init)=>{
    if(init.method!=="POST") return catalog("gpt-oss-120b","Qwen3.5-397B-A17B");
    assert.equal(init.headers.Authorization,undefined);
    const model=JSON.parse(init.body).model;models.push(model);
    return model==="gpt-oss-120b" ? new Response("",{status:429}) : chat(model);
  });
  const result=await app.askAiJson("S","D",{...personal("openai"),mode:"free",freeModel:"ovhcloud:gpt-oss-120b"},"private");
  assert.equal(models[0],"gpt-oss-120b");
  assert.equal(result.provenance.attempts.length,2);
});
test("OpenRouter shared free quota blocks all its aliases; OVH remains available", async () => {
  const models=[];
  const app=load(async(url,init)=>{
    if(init.method!=="POST") return url.includes("openrouter")
      ? Response.json({data:[{id:"free:model:free",pricing:{prompt:0,completion:0}},{id:"paid:model",pricing:{prompt:1,completion:1}}]})
      : catalog("gpt-oss-120b");
    const b=JSON.parse(init.body);models.push(b.model);
    if(url.includes("openrouter")){
      assert.equal(b.provider.max_price.prompt,0);
      assert.equal(b.provider.max_price.completion,0);
      return new Response("",{status:429,headers:{"Retry-After":"120"}});
    }
    assert.equal(init.headers.Authorization,undefined);
    return chat(b.model);
  },{OPENROUTER_API_KEY:"platform"});
  await app.askAiJson("S","D");
  await app.askAiJson("S","D2",{...personal("openai"),mode:"free",freeModel:"openrouter:free:model:free"});
  assert.equal(models.filter(m=>m==="openrouter/free" || m.includes(":free")).length,1);
});
test("exhausted free pool shows model attempts and cooldown without paid fallback",async()=>{
  const models=[];
  const app=load(async(_url,init)=>{
    if(init.method!=="POST") return catalog("gpt-oss-120b","Qwen3.5-397B-A17B");
    models.push(JSON.parse(init.body).model);
    return new Response("",{status:429,headers:{"Retry-After":"120"}});
  });
  await assert.rejects(app.askAiJson("S","one"),/Aguarde 1\d\d segundos.*Nenhum modelo pago/);
  assert.equal(models.length,3);
  await assert.rejects(app.askAiJson("S","two"),/Aguarde/);
  assert.equal(models.length,3);
});
const eventStream = (chunks) =>
  new Response(chunks.join("\r\n\r\n") + "\r\n\r\n", {
    headers: { "content-type": "text/event-stream" },
  });
test("free streaming preserves JSON, Unicode, provenance and completion checks", async () => {
  const app = load(async (_, init) => {
    assert.equal(JSON.parse(init.body).stream, true);
    return eventStream([
      ": keepalive",
      'data: {"model":"actual-stream-model","choices":[{"delta":{"content":"{\\"value\\":\\"α"}}]}',
      'data: {"choices":[{"delta":{"content":" β\\"}"},"finish_reason":"stop"}]}',
      "data: [DONE]",
    ]);
  });
  const r = await app.askAiJson("S", "P");
  assert.equal(r.data.value, "α β");
  assert.equal(r.provenance.model, "actual-stream-model");
});
test("stream errors, incomplete outputs and malformed events cannot become scientific results", async () => {
  for (const frames of [
    ['data: {"choices":[{"delta":{"content":"{\\"ok\\":true}"}}]}', "data: [DONE]"],
    [
      'data: {"choices":[{"delta":{"content":"{\\"ok\\":true}"},"finish_reason":"length"}]}',
      "data: [DONE]",
    ],
    ["data: broken", "data: [DONE]"],
  ])
    await assert.rejects(load(async () => eventStream(frames)).askAiJson("S", "P"));
  const quota = load(async (_url, init) => init.method === "POST" ? eventStream(['data: {"error":{"code":429,"message":"secret"}}']) : catalog("Meta-Llama-3_3-70B-Instruct","gpt-oss-120b"));
  await assert.rejects(quota.askAiJson("S", "P"), /quota/);
  await assert.rejects(quota.askAiJson("S", "P"), /Aguarde/);
});
test("SSE parsing tolerates transport chunks split inside UTF-8 characters and event delimiters", async () => {
  const content =
    'data: {"model":"stream-model","choices":[{"delta":{"content":"{\\\"label\\\":\\\"α\\\"}"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  const bytes = new TextEncoder().encode(content.replace(/\\\\/g, "\\"));
  const app = load(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
            controller.close();
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      ),
  );
  const result = await app.askAiJson("S", "P");
  assert.equal(result.data.label, "α");
});

test("a selected free OVH model never receives a personal key", async () => {
  const app=load(async (url,init)=>{
    assert.match(url,/ovh/);
    assert.equal(init.headers.Authorization,undefined);
    assert.equal(JSON.parse(init.body).model,"another-free-model");
    return chat("another-free-model");
  });
  const r=await app.askAiJson("S","P",{...personal("openai"),mode:"free",freeModel:"ovhcloud:another-free-model"},"private");
  assert.equal(r.provenance.model,"another-free-model");
});
test("selected reasoning effort is sent only to a supported OpenAI reasoning model", async()=>{
  const app=load(async(url,init)=>{
    assert.match(url,/api.openai.com/);
    const b=JSON.parse(init.body);
    assert.equal(b.model,"gpt-5.2");
    assert.equal(b.reasoning_effort,"high");
    assert.equal(b.max_completion_tokens,24576);
    return chat("gpt-5.2");
  });
  await app.askAiJson("S","P",{...personal("openai"),model:"gpt-5.2",reasoningEffort:"high"},"private");
});

test("free provider fallback also rejects structurally valid JSON failing scientific validation", async () => {
  let attempts = 0;
  const app = load(async (_url, init) => {
    if (init.method !== "POST") return catalog("Meta-Llama-3_3-70B-Instruct", "gpt-oss-120b");
    attempts++;
    return chat("actual-model", attempts === 1 ? '{"ok":false}' : '{"ok":true}');
  });
  const result = await app.askAiJson("S", "unchanged evidence", undefined, undefined, undefined, data => {
    if (!data.ok) throw new Error("Missing support");
    return data;
  });
  assert.equal(attempts, 2);
  assert.equal(result.data.ok, true);
  assert.equal(result.provenance.attempts[0].outcome, "scientific_validation");
});

test("bounded fallback can pass six distinct rate-limited models without retrying a blocked scope", async () => {
  const models = [];
  const roster = ["Meta-Llama-3_3-70B-Instruct","Qwen3.5-397B-A17B","gpt-oss-120b","DeepSeek-V4.1-Flash-1017","Qwen3.6-27B","qwen3.6-35b-a3b","Mistral-Small-3.2-24B-Instruct-2506"];
  const app = load(async (_url,init)=>{
    if(init.method!=="POST") return catalog(...roster);
    const model=JSON.parse(init.body).model;
    models.push(model);
    if (models.length<=6) return new Response("",{status:429,headers:{"Retry-After":"120"}});
    return chat(model);
  });
  const r=await app.askAiJson("S","dossier");
  assert.equal(r.provenance.attempts.length,7);
  assert.equal(new Set(models).size,7);
  assert.equal(r.provenance.attempts.at(-1).outcome,"ok");
});
test("preserves validation failure diagnosis even if a later model is rate limited", async () => {
  const roster=["Meta-Llama-3_3-70B-Instruct","gpt-oss-120b"];
  const app=load(async (_url,init)=>{
    if(init.method!=="POST") return catalog(...roster);
    const model=JSON.parse(init.body).model;
    return model===roster[0]?chat(model):new Response("",{status:429,headers:{"Retry-After":"120"}});
  });
  await assert.rejects(app.askAiJson("S","dossier",undefined,undefined,undefined,()=>{throw Error("Missing validated citation")}),/rejeitada pela validação científica.*scientific_validation.*quota/);
});


test("Kilo free model is anonymous; shared 429 switches to OVH without calling other Kilo models", async () => {
  const calls = [];
  const app = load(async (url, init) => {
    calls.push(url);
    if (url.includes("kilo.ai")) {
      assert.equal(init.headers.Authorization, undefined);
      assert.equal(JSON.parse(init.body).model, "kilo-auto/free");
      return new Response("", { status: 429, headers: { "retry-after": "120" } });
    }
    assert.match(url, /ovh/);
    return chat();
  }, { AI_DISABLE_KILO: "0" });
  for (let i=0;i<2;i++) assert.equal((await app.askAiJson("S", "public evidence")).provenance.provider, "ovhcloud");
  assert.equal(calls.filter(x=>x.includes("kilo.ai")).length, 1);
});
test("Kilo free inference honors zero-cost model and scientific validator", async () => {
  const app = load(async (url, init) => {
    assert.match(url, /ai-gateway.kilo.ai/);
    const body = JSON.parse(init.body);
    assert.equal(body.model, "kilo-auto/free");
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(body.response_format, undefined);
    assert.equal(body.stream, false);
    return chat("prime-intellect/intellect-4:free");
  }, { AI_DISABLE_KILO: "0" });
  const r = await app.askAiJson("S", "public evidence", undefined, "do-not-send", {type:"object"}, data => {
    assert.equal(data.ok,true); return data;
  });
  assert.equal(r.provenance.provider, "kilo");
  await assert.rejects(app.askAiJson("S", "P", {mode:"free", freeModel:"kilo:kilo-auto/paid"}), /Modelo gratuito/);
});
