import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { hypothesisJsonSchema } from "../src/lib/hypothesis-schema.ts";

const require = createRequire(import.meta.url);
const js = ts.transpileModule(
  readFileSync(new URL("../src/lib/ai.server.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
function adapter(fetch, env = {}) {
  const exports = {};
  const logs = [];
  vm.runInNewContext(js, {
    exports,
    require: (id) => {
      assert.equal(id, "./ai-settings");
      return require("../src/lib/ai-settings.ts");
    },
    process: { env: { AI_DISABLE_KILO: "1", ...env } },
    fetch,
    URL,
    TextDecoder,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    console: { warn: (...args) => logs.push(args) },
  });
  return { ...exports, logs };
}
const chat = () =>
  Response.json({ choices: [{ finish_reason: "stop", message: { content: '{"ok":true}' } }] });
const personal = { mode: "personal", provider: "openai", model: "specific" };
const local = { mode: "free", freeModel: "ollama:local", model: "client-model" };
const configured = { AI_OLLAMA_MODEL: "qwen3:8b", OPENROUTER_API_KEY: "server-secret" };
const metadata = (extra = {}) => Response.json({ details: { format: "gguf" }, ...extra });
const identity = (value) => value;

test("Ollama accepts only the configured model and sends no secret or dossier to other hosts", async () => {
  const calls = [];
  const app = adapter(async (url, init) => {
    calls.push([url, init]);
    return url.endsWith("/api/show") ? metadata() : chat();
  }, configured);
  const result = await app.askAiJson(
    "S",
    "dossier",
    local,
    "visitor-secret",
    hypothesisJsonSchema,
    identity,
  );
  assert.equal(result.provenance.provider, "ollama");
  assert.equal(result.provenance.model, "qwen3:8b");
  assert.deepEqual(
    calls.map(([url]) => url),
    ["http://127.0.0.1:11434/api/show", "http://127.0.0.1:11434/v1/chat/completions"],
  );
  for (const [, init] of calls) {
    assert.equal(init.redirect, "manual");
    assert.equal(JSON.parse(init.body).model, "qwen3:8b");
    assert.doesNotMatch(JSON.stringify(init), /secret|client-model/);
  }
  assert.doesNotMatch(calls[0][1].body, /dossier/);
  const format = JSON.parse(calls[1][1].body).response_format;
  assert.equal(format.type, "json_schema");
  assert.equal(format.json_schema.strict, true);
  assert.deepEqual(format.json_schema.schema, hypothesisJsonSchema);
});

test("Ollama is opt-in only, never a fallback, and rejects cloud tags and user-supplied models", async () => {
  for (const model of [undefined, "qwen3:cloud", "qwen3:8b-cloud", "https://example.org"]) {
    let calls = 0;
    const app = adapter(
      async () => {
        calls++;
        return chat();
      },
      { AI_OLLAMA_MODEL: model },
    );
    await assert.rejects(app.askAiJson("S", "P", local), /AI_OLLAMA_MODEL/);
    assert.equal(calls, 0);
  }
  const calls = [];
  const app = adapter(async (url) => {
    calls.push(url);
    return url.endsWith("/models")
      ? Response.json({ data: [] })
      : new Response(null, { status: 429 });
  }, configured);
  await assert.rejects(app.askAiJson("S", "P", { ...local, freeModel: "ollama:arbitrary" }));
  assert.equal(calls.length, 0);
  assert.ok(
    (await app.aiModelCatalog()).freeModels.some(
      (m) => m.id === local.freeModel && m.label.includes("qwen3:8b"),
    ),
  );
  await assert.rejects(app.askAiJson("S", "P"), /Nenhum modelo pago/);
  assert.ok(calls.every((url) => url.startsWith("https://")));
});

test("Ollama refuses remote aliases, missing metadata and redirects before inference, with no external fallback", async () => {
  for (const response of [
    metadata({ remote_model: "alias" }),
    metadata({ remote_host: "remote" }),
    Response.json({}),
    new Response(null, { status: 307 }),
  ]) {
    const calls = [];
    const app = adapter(async (url, init) => {
      calls.push([url, init.body]);
      return response;
    }, configured);
    await assert.rejects(app.askAiJson("S", "dossier", local));
    assert.deepEqual(calls, [["http://127.0.0.1:11434/api/show", '{"model":"qwen3:8b"}']]);
  }
  const calls = [];
  const app = adapter(async (url) => {
    calls.push(url);
    return url.endsWith("/show") ? metadata() : new Response(null, { status: 503 });
  }, configured);
  await assert.rejects(app.askAiJson("S", "P", local));
  assert.equal(calls.length, 2);
  assert.ok(calls.every((url) => url.startsWith("http://127.0.0.1:11434/")));
});

for (const provider of ["anthropic", "gemini"]) {
  test(
    provider + " uses native structured output and enforces the application validator",
    async () => {
      let body;
      const app = adapter(async (_, init) => {
        body = JSON.parse(init.body);
        return provider === "anthropic"
          ? Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: "{}" }] })
          : Response.json({
              candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }],
            });
      });
      await assert.rejects(
        app.askAiJson("S", "P", { ...personal, provider }, "key", hypothesisJsonSchema, () => {
          throw new Error("missing references");
        }),
        /scientific_validation/,
      );
      const schema =
        provider === "anthropic"
          ? body.output_config.format.schema
          : body.generationConfig.responseJsonSchema;
      assert.deepEqual(schema.required, hypothesisJsonSchema.required);
      assert.deepEqual(schema.properties.decision.enum, ["propose", "reject"]);
      assert.equal(schema.properties.readings.items.properties.excerpt.minLength, undefined);
      assert.equal(schema.properties.confidence.maximum, provider === "anthropic" ? undefined : 1);
      assert.equal(hypothesisJsonSchema.properties.confidence.maximum, 1);
    },
  );
}

test("only an explicit schema rejection allows a same-model JSON retry, with validation and redacted diagnostics", async () => {
  const calls = [];
  const app = adapter(async (url, init) => {
    calls.push([url, JSON.parse(init.body)]);
    return calls.length === 1
      ? Response.json(
          { error: { message: "json_schema is not supported secret", param: "response_format" } },
          { status: 400 },
        )
      : chat();
  });
  await assert.rejects(
    app.askAiJson("S", "dossier", personal, "key", hypothesisJsonSchema, () => {
      throw new Error("invalid evidence");
    }),
    /scientific_validation/,
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], calls[1][0]);
  const [first, second] = calls.map(([, body]) => body);
  assert.equal(first.response_format.type, "json_schema");
  assert.equal(second.response_format.type, "json_object");
  assert.deepEqual({ ...first, response_format: second.response_format }, second);
  assert.doesNotMatch(JSON.stringify(app.logs), /secret|dossier/);
});

test("ambiguous paid completions, bad keys, credits and ordinary 400s never retry or leak payloads", async () => {
  for (const [response, code] of [
    [new Response(null, { status: 408 }), "timeout"],
    [new Response(null, { status: 504 }), "timeout"],
    [new TypeError("secret transport"), "network"],
    [Response.json({ error: { code: 503, message: "secret" } }), "unavailable"],
    [
      Response.json({ error: { message: "secret", code: "insufficient_quota" } }, { status: 429 }),
      "credits",
    ],
    [
      Response.json(
        { error: { message: "secret", details: [{ reason: "API_KEY_INVALID" }] } },
        { status: 400 },
      ),
      "credentials",
    ],
    [
      Response.json(
        { error: { message: "secret", code: "context_length_exceeded" } },
        { status: 400 },
      ),
      "context",
    ],
    [Response.json({ error: { message: "secret", param: "model" } }, { status: 400 }), "request"],
  ]) {
    let calls = 0;
    const app = adapter(async () => {
      calls++;
      if (response instanceof Error) throw response;
      return response;
    });
    await assert.rejects(
      app.askAiJson("S", "P", personal, "key", hypothesisJsonSchema, identity),
      (error) => {
        assert.ok(error.message.endsWith(": " + code + "]"), error.message);
        assert.doesNotMatch(error.message, /secret/);
        return true;
      },
    );
    assert.equal(calls, 1);
    assert.doesNotMatch(JSON.stringify(app.logs), /secret/);
  }
});

test("OpenRouter parameter rejection preserves zero price on recovery and the validated model", async () => {
  const calls = [];
  const app = adapter(async (url, init) => {
    calls.push([url, JSON.parse(init.body)]);
    return calls.length === 1
      ? Response.json(
          { error: { message: "No endpoints found that support the requested parameters" } },
          { status: 404 },
        )
      : chat();
  }, configured);
  const result = await app.askAiJson(
    "S",
    "dossier",
    undefined,
    undefined,
    hypothesisJsonSchema,
    (v) => ({ validated: v.ok }),
  );
  assert.equal(calls.length, 2);
  for (const [url, body] of calls) {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(body.model, "openrouter/free");
    assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0 });
  }
  assert.equal(result.provenance.attempts[0].outcome, "schema");
  assert.equal(result.data.validated, true);
});

test("schema relaxation requires a validator and never retries a refusal", async () => {
  for (const response of [
    Response.json({ error: { message: "unsupported response_format" } }, { status: 422 }),
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: '{"ok":true}', refusal: "refusal" } }],
    }),
  ]) {
    let count = 0;
    const app = adapter(async () => {
      count++;
      return response;
    });
    await assert.rejects(
      app.askAiJson("S", "P", personal, "key", hypothesisJsonSchema),
      /schema|recusou/,
    );
    assert.equal(count, 1);
  }
});
