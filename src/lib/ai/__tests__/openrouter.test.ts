import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AIError,
  chatCompletionJson,
  chatCompletionWithFallback,
  chatCompletionWithTools,
  getConfiguredAIProviders,
  getFastModel,
  resetAIProviderCooldowns,
  streamChatCompletion,
} from "../openrouter";

const ENV_KEYS = [
  "OPENROUTER_API_KEY",
  "OPENROUTER_MODEL",
  "OPENROUTER_MODEL_FAST",
  "OPENROUTER_FALLBACK_MODELS",
  "GEMINI_API_KEY",
  "GOOGLE_AI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_MODEL_FAST",
  "GROQ_API_KEY",
  "GROQ_MODEL",
  "GROQ_MODEL_FAST",
  "XAI_API_KEY",
  "GROK_API_KEY",
  "XAI_MODEL",
  "GROK_MODEL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "AI_BACKUP_BASE_URL",
  "AI_BACKUP_API_KEY",
  "AI_BACKUP_MODEL",
  "AI_PROVIDER_ORDER",
] as const;

describe("Multi-provider AI client", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";
    resetAIProviderCooldowns();
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    resetAIProviderCooldowns();
  });

  it("throws not_configured when no provider API keys are configured", async () => {
    delete process.env.OPENROUTER_API_KEY;
    await expect(
      chatCompletionWithTools([{ role: "user", content: "hi" }])
    ).rejects.toMatchObject({ code: "not_configured" });
  });

  it("retries 429 and 5xx and succeeds with token usage on single provider", async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls++;
      if (calls === 1) {
        return new Response("rate limit", {
          status: 429,
          headers: { "retry-after": "0" },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "ok", tool_calls: [] }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
        { status: 200 }
      );
    };

    const res = await chatCompletionWithTools([{ role: "user", content: "hi" }], {
      fetchFn: fakeFetch,
      maxRetries: 2,
    });
    expect(calls).toBe(2);
    expect(res.content).toBe("ok");
    expect(res.usage.totalTokens).toBe(15);
    expect(res.provider).toBe("openrouter");
  });

  it("aborts via AbortController on timeout", async () => {
    const fakeFetch: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });

    await expect(
      chatCompletionWithTools([{ role: "user", content: "hi" }], {
        fetchFn: fakeFetch,
        timeoutMs: 30,
        maxRetries: 0,
      })
    ).rejects.toBeInstanceOf(AIError);
  });

  it("parses SSE streaming text deltas, tool call deltas, and usage", async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc1","function":{"name":"get_tasks","arguments":"{\\"status\\""}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":":\\"pending\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
      'data: {"usage":{"prompt_tokens":12,"completion_tokens":8,"total_tokens":20}}\n\n',
      "data: [DONE]\n\n",
    ].join("");

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(sse));
        controller.close();
      },
    });

    const fakeFetch: typeof fetch = async () => new Response(stream, { status: 200 });

    const events = [];
    for await (const ev of streamChatCompletion([{ role: "user", content: "hi" }], {
      fetchFn: fakeFetch,
    })) {
      events.push(ev);
    }

    expect(events.some((e) => e.type === "text_delta" && e.text === "Hello ")).toBe(true);
    expect(events.some((e) => e.type === "tool_call_delta" && e.name === "get_tasks")).toBe(true);
    expect(events.some((e) => e.type === "usage" && e.usage.totalTokens === 20)).toBe(true);
    expect(events.some((e) => e.type === "done" && e.finishReason === "tool_calls")).toBe(true);
  });

  it("performs one repair retry on invalid JSON output", async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls++;
      const content = calls === 1 ? "not valid json" : '{"name":"Alice"}';
      return new Response(
        JSON.stringify({
          choices: [{ message: { content }, finish_reason: "stop" }],
          usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 },
        }),
        { status: 200 }
      );
    };

    const res = await chatCompletionJson(
      [{ role: "user", content: "json" }],
      z.object({ name: z.string() }),
      { fetchFn: fakeFetch }
    );
    expect(calls).toBe(2);
    expect(res.data).toEqual({ name: "Alice" });
    expect(res.usage.totalTokens).toBe(20);
  });

  it("fails over immediately from OpenRouter quota/rate limit to Gemini Flash, Groq, and xAI Grok", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.AI_BACKUP_BASE_URL = "https://custom.example.com/v1";
    process.env.AI_BACKUP_MODEL = "custom-model";

    const attempted: Array<{ url: string; model: string }> = [];
    const fakeFetch: typeof fetch = async (url, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      const urlStr = String(url);
      attempted.push({ url: urlStr, model: body.model });

      if (urlStr.includes("openrouter.ai")) {
        return new Response("Insufficient credits", { status: 402 });
      }
      if (urlStr.includes("generativelanguage.googleapis.com")) {
        return new Response("Rate limit", { status: 429 });
      }
      if (urlStr.includes("api.groq.com")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "from groq" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
          }),
          { status: 200 }
        );
      }
      return new Response("Unexpected call", { status: 500 });
    };

    const res = await chatCompletionWithTools([{ role: "user", content: "hello" }], {
      fetchFn: fakeFetch,
    });

    expect(res.content).toBe("from groq");
    expect(res.provider).toBe("groq");
    expect(res.model).toBe("llama-3.3-70b-versatile");
    expect(attempted).toEqual([
      { url: "https://openrouter.ai/api/v1/chat/completions", model: "openai/gpt-oss-120b" },
      {
        url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        model: "gemini-2.5-flash",
      },
      { url: "https://api.groq.com/openai/v1/chat/completions", model: "llama-3.3-70b-versatile" },
    ]);

    // Subsequent call should prioritize Groq immediately because OpenRouter & Gemini are cooled down
    attempted.length = 0;
    const res2 = await chatCompletionWithTools([{ role: "user", content: "second" }], {
      fetchFn: fakeFetch,
    });
    expect(res2.provider).toBe("groq");
    expect(attempted).toEqual([
      { url: "https://api.groq.com/openai/v1/chat/completions", model: "llama-3.3-70b-versatile" },
    ]);
  });

  it("respects AI_PROVIDER_ORDER, OPENROUTER_FALLBACK_MODELS, and fast model selection", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL_FAST = "gemini-2.5-flash-lite";
    process.env.GROK_API_KEY = "test-grok-key";
    process.env.OPENROUTER_MODEL_FAST = "openai/gpt-4o-mini";
    process.env.OPENROUTER_FALLBACK_MODELS = "google/gemini-2.5-flash,x-ai/grok-3-mini";
    process.env.AI_PROVIDER_ORDER = "gemini,openrouter,xai";

    const providers = getConfiguredAIProviders();
    expect(providers.map((p) => p.provider)).toEqual(["gemini", "openrouter", "xai"]);

    const attempted: Array<{ url: string; model: string }> = [];
    const fakeFetch: typeof fetch = async (url, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      const urlStr = String(url);
      attempted.push({ url: urlStr, model: body.model });
      if (urlStr.includes("generativelanguage.googleapis.com")) {
        return new Response("down", { status: 503 });
      }
      if (body.model === "openai/gpt-4o-mini") {
        return new Response("limited", { status: 429 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "fast fallback ok" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
        { status: 200 }
      );
    };

    const res = await chatCompletionWithTools([{ role: "user", content: "classify" }], {
      model: getFastModel(),
      maxRetries: 0,
      fetchFn: fakeFetch,
    });

    expect(res.content).toBe("fast fallback ok");
    expect(attempted).toEqual([
      {
        url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        model: "gemini-2.5-flash-lite",
      },
      { url: "https://openrouter.ai/api/v1/chat/completions", model: "openai/gpt-4o-mini" },
      { url: "https://openrouter.ai/api/v1/chat/completions", model: "google/gemini-2.5-flash" },
    ]);
  });

  it("fails over across providers in chatCompletionWithFallback when primary produces invalid output", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const calls: string[] = [];

    const fakeFetch: typeof fetch = async (url) => {
      const urlStr = String(url);
      calls.push(urlStr);
      if (urlStr.includes("openrouter.ai")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "I cannot output JSON" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
          usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        }),
        { status: 200 }
      );
    };

    const res = await chatCompletionWithFallback(
      [{ role: "user", content: "json" }],
      (raw) => z.object({ ok: z.boolean() }).parse(JSON.parse(raw)),
      { fetchFn: fakeFetch }
    );

    expect(res.provider).toBe("gemini");
    expect(res.data).toEqual({ ok: true });
    // 2 calls to OpenRouter (initial + repair), then 1 call to Gemini
    expect(calls.filter((u) => u.includes("openrouter.ai"))).toHaveLength(2);
    expect(calls.filter((u) => u.includes("generativelanguage.googleapis.com"))).toHaveLength(1);
  });

  it("fails over streamChatCompletion when primary fails before first token", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const sse = 'data: {"choices":[{"delta":{"content":"Backup stream"}}]}\n\ndata: [DONE]\n\n';
    const encoder = new TextEncoder();

    const fakeFetch: typeof fetch = async (url) => {
      if (String(url).includes("openrouter.ai")) {
        return new Response("rate limit", { status: 429 });
      }
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(sse));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    };

    const chunks: string[] = [];
    for await (const ev of streamChatCompletion([{ role: "user", content: "hi" }], {
      fetchFn: fakeFetch,
    })) {
      if (ev.type === "text_delta") chunks.push(ev.text);
    }
    expect(chunks.join("")).toBe("Backup stream");
  });
});
