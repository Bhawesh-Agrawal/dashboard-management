import { z } from "zod";

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const GEMINI_OPENAI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const XAI_API_URL = "https://api.x.ai/v1/chat/completions";
const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;
const SHORT_COOLDOWN_MS = 30_000;
const RATE_LIMIT_COOLDOWN_MS = 60_000;
const AUTH_OR_QUOTA_COOLDOWN_MS = 300_000;

export type AIProviderName =
  | "openrouter"
  | "gemini"
  | "groq"
  | "xai"
  | "openai"
  | "custom";

const DEFAULT_PROVIDER_ORDER: AIProviderName[] = [
  "openrouter",
  "gemini",
  "groq",
  "xai",
  "openai",
  "custom",
];

const VALID_PROVIDERS = new Set<AIProviderName>(DEFAULT_PROVIDER_ORDER);

export type AIErrorCode =
  | "not_configured"
  | "rate_limited"
  | "timeout"
  | "provider_error"
  | "invalid_output"
  | "budget_exceeded";

export class AIError extends Error {
  readonly code: AIErrorCode;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly provider?: AIProviderName;

  constructor(
    code: AIErrorCode,
    message: string,
    options?: {
      status?: number;
      retryAfterMs?: number;
      cause?: unknown;
      provider?: AIProviderName;
    }
  ) {
    super(message);
    this.name = "AIError";
    this.code = code;
    this.status = options?.status;
    this.retryAfterMs = options?.retryAfterMs;
    this.provider = options?.provider;
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export interface AIToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AIToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: AIToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string; name?: string };

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ChatCompletionOptions {
  model?: string;
  tier?: "default" | "fast";
  providerOrder?: AIProviderName[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  tools?: AIToolDefinition[];
  toolChoice?:
    | "auto"
    | "none"
    | "required"
    | { type: "function"; function: { name: string } };
  responseFormat?: { type: "json_object" };
  fetchFn?: typeof fetch;
  maxRetries?: number;
  repairPrompt?: string;
}

export interface ChatCompletionToolResult {
  content: string | null;
  toolCalls: AIToolCall[];
  finishReason: string | null;
  usage: TokenUsage;
  model: string;
  provider?: AIProviderName;
}

export type AIStreamEvent =
  | { type: "text_delta"; text: string }
  | {
      type: "tool_call_delta";
      index: number;
      id?: string;
      name?: string;
      argumentsDelta?: string;
    }
  | { type: "usage"; usage: TokenUsage }
  | { type: "done"; finishReason: string | null };

export type AIResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: AIErrorCode };

export interface AIProviderTarget {
  id: string;
  provider: AIProviderName;
  url: string;
  apiKey?: string;
  model: string;
  headers?: Record<string, string>;
}

const targetCooldowns = new Map<string, number>();

export function resetAIProviderCooldowns(): void {
  targetCooldowns.clear();
}

export function getAssistantModel(): string {
  return process.env.OPENROUTER_MODEL || "openai/gpt-oss-120b";
}

export function getFastModel(): string {
  return process.env.OPENROUTER_MODEL_FAST || getAssistantModel();
}

export function getAppUrl(): string {
  return process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "https://codexdash.app";
}

function parseCsv(value: string | undefined): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of value.split(",")) {
    const trimmed = part.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function resolveProviderOrder(override?: AIProviderName[]): AIProviderName[] {
  if (override && override.length > 0) {
    return override;
  }
  const configured = parseCsv(process.env.AI_PROVIDER_ORDER).filter((p): p is AIProviderName =>
    VALID_PROVIDERS.has(p as AIProviderName)
  );
  if (configured.length === 0) {
    return DEFAULT_PROVIDER_ORDER;
  }
  const seen = new Set<AIProviderName>(configured);
  const rest = DEFAULT_PROVIDER_ORDER.filter((p) => !seen.has(p));
  return [...configured, ...rest];
}

function normalizeChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions")) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

function buildModelsForProvider(
  primary: string,
  fallbacksEnv?: string
): string[] {
  const seen = new Set<string>([primary]);
  const models = [primary];
  for (const m of parseCsv(fallbacksEnv)) {
    if (!seen.has(m)) {
      seen.add(m);
      models.push(m);
    }
  }
  return models;
}

function resolveTargets(options?: ChatCompletionOptions): AIProviderTarget[] {
  const isFast =
    options?.tier === "fast" ||
    (options?.model !== undefined &&
      options.model === getFastModel() &&
      options.model !== getAssistantModel()) ||
    (options?.model !== undefined &&
      process.env.OPENROUTER_MODEL_FAST !== undefined &&
      options.model === process.env.OPENROUTER_MODEL_FAST);

  const order = resolveProviderOrder(options?.providerOrder);
  const targets: AIProviderTarget[] = [];

  for (const provider of order) {
    if (provider === "openrouter") {
      const apiKey = process.env.OPENROUTER_API_KEY?.trim();
      if (!apiKey) continue;
      const primary =
        options?.model || (isFast ? getFastModel() : getAssistantModel());
      const models = buildModelsForProvider(
        primary,
        process.env.OPENROUTER_FALLBACK_MODELS
      );
      for (const model of models) {
        targets.push({
          id: `openrouter:${model}`,
          provider: "openrouter",
          url: OPENROUTER_API_URL,
          apiKey,
          model,
          headers: {
            "HTTP-Referer": getAppUrl(),
            "X-Title": "CodexDash",
          },
        });
      }
      continue;
    }

    if (provider === "gemini") {
      const apiKey = (
        process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY
      )?.trim();
      if (!apiKey) continue;
      const primary = isFast
        ? process.env.GEMINI_MODEL_FAST ||
          process.env.GEMINI_MODEL ||
          "gemini-2.5-flash"
        : process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const models = buildModelsForProvider(
        primary,
        process.env.GEMINI_FALLBACK_MODELS
      );
      for (const model of models) {
        targets.push({
          id: `gemini:${model}`,
          provider: "gemini",
          url: GEMINI_OPENAI_API_URL,
          apiKey,
          model,
        });
      }
      continue;
    }

    if (provider === "groq") {
      const apiKey = process.env.GROQ_API_KEY?.trim();
      if (!apiKey) continue;
      const primary = isFast
        ? process.env.GROQ_MODEL_FAST ||
          process.env.GROQ_MODEL ||
          "llama-3.1-8b-instant"
        : process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
      const models = buildModelsForProvider(
        primary,
        process.env.GROQ_FALLBACK_MODELS
      );
      for (const model of models) {
        targets.push({
          id: `groq:${model}`,
          provider: "groq",
          url: GROQ_API_URL,
          apiKey,
          model,
        });
      }
      continue;
    }

    if (provider === "xai") {
      const apiKey = (process.env.XAI_API_KEY || process.env.GROK_API_KEY)?.trim();
      if (!apiKey) continue;
      const primary = isFast
        ? process.env.XAI_MODEL_FAST ||
          process.env.GROK_MODEL_FAST ||
          process.env.XAI_MODEL ||
          process.env.GROK_MODEL ||
          "grok-3-mini"
        : process.env.XAI_MODEL || process.env.GROK_MODEL || "grok-3-mini";
      const models = buildModelsForProvider(
        primary,
        process.env.XAI_FALLBACK_MODELS || process.env.GROK_FALLBACK_MODELS
      );
      for (const model of models) {
        targets.push({
          id: `xai:${model}`,
          provider: "xai",
          url: XAI_API_URL,
          apiKey,
          model,
        });
      }
      continue;
    }

    if (provider === "openai") {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) continue;
      const primary = isFast
        ? process.env.OPENAI_MODEL_FAST ||
          process.env.OPENAI_MODEL ||
          "gpt-4o-mini"
        : process.env.OPENAI_MODEL || "gpt-4o-mini";
      const models = buildModelsForProvider(
        primary,
        process.env.OPENAI_FALLBACK_MODELS
      );
      for (const model of models) {
        targets.push({
          id: `openai:${model}`,
          provider: "openai",
          url: OPENAI_API_URL,
          apiKey,
          model,
        });
      }
      continue;
    }

    if (provider === "custom") {
      const baseUrl = process.env.AI_BACKUP_BASE_URL?.trim();
      const primary = process.env.AI_BACKUP_MODEL?.trim();
      if (!baseUrl || !primary) continue;
      const apiKey = process.env.AI_BACKUP_API_KEY?.trim();
      const url = normalizeChatCompletionsUrl(baseUrl);
      const models = buildModelsForProvider(
        primary,
        process.env.AI_BACKUP_FALLBACK_MODELS
      );
      for (const model of models) {
        targets.push({
          id: `custom:${model}`,
          provider: "custom",
          url,
          apiKey: apiKey || undefined,
          model,
        });
      }
    }
  }

  return targets;
}

function orderTargetsByCooldown(targets: AIProviderTarget[]): AIProviderTarget[] {
  if (targets.length <= 1) return targets;
  const now = Date.now();
  const ready: AIProviderTarget[] = [];
  const cooled: Array<{ target: AIProviderTarget; until: number }> = [];

  for (const target of targets) {
    const until = targetCooldowns.get(target.id) ?? 0;
    if (until <= now) {
      ready.push(target);
    } else {
      cooled.push({ target, until });
    }
  }

  cooled.sort((a, b) => a.until - b.until);
  return [...ready, ...cooled.map((c) => c.target)];
}

export function getConfiguredAIProviders(): Array<{
  provider: AIProviderName;
  models: string[];
}> {
  const targets = resolveTargets();
  const grouped = new Map<AIProviderName, string[]>();
  for (const t of targets) {
    const existing = grouped.get(t.provider);
    if (existing) {
      existing.push(t.model);
    } else {
      grouped.set(t.provider, [t.model]);
    }
  }
  return Array.from(grouped.entries()).map(([provider, models]) => ({
    provider,
    models,
  }));
}

function setTargetCooldown(targetId: string, durationMs: number): void {
  if (durationMs <= 0) return;
  targetCooldowns.set(targetId, Date.now() + durationMs);
}

function clearTargetCooldown(targetId: string): void {
  targetCooldowns.delete(targetId);
}

function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 30_000);
  }
  const dateMs = Date.parse(headerVal);
  if (!Number.isNaN(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), 30_000);
  }
  return undefined;
}

function normalizeUsage(raw: unknown): TokenUsage {
  const u = (raw && typeof raw === "object" ? raw : {}) as {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  const promptTokens = Number(u.prompt_tokens) || 0;
  const completionTokens = Number(u.completion_tokens) || 0;
  const totalTokens = Number(u.total_tokens) || promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}

function linkSignals(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new AIError("timeout", `AI request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

async function sleepWithJitter(baseMs: number): Promise<void> {
  const jitter = Math.floor(Math.random() * 150);
  await new Promise((resolve) => setTimeout(resolve, baseMs + jitter));
}

function isQuotaOrAuthFailure(status: number, errorText: string): boolean {
  if (status === 401 || status === 402 || status === 403 || status === 404) {
    return true;
  }
  if (status === 429 && /quota|credit|billing|limit exceeded|insufficient/i.test(errorText)) {
    return true;
  }
  return false;
}

async function fetchProviderTarget(
  target: AIProviderTarget,
  baseBody: Record<string, unknown>,
  options: ChatCompletionOptions | undefined,
  hasBackupTargets: boolean
): Promise<Response> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options?.maxRetries ?? (hasBackupTargets ? 1 : MAX_RETRIES);

  const requestBody: Record<string, unknown> = {
    ...baseBody,
    model: target.model,
  };

  let strippedResponseFormat = false;
  let strippedStreamOptions = false;
  let attempt = 0;

  while (true) {
    const { signal, cleanup, didTimeout } = linkSignals(timeoutMs, options?.signal);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...target.headers,
      };
      if (target.apiKey) {
        headers.Authorization = `Bearer ${target.apiKey}`;
      }

      const response = await fetchFn(target.url, {
        method: "POST",
        signal,
        headers,
        body: JSON.stringify(requestBody),
      });

      if (response.ok) {
        clearTargetCooldown(target.id);
        return response;
      }

      const errorText = (await response.text().catch(() => "")).slice(0, 200);
      const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));

      // Some OpenAI-compatible providers/models reject response_format or stream_options
      if (response.status === 400) {
        if (requestBody.response_format && !strippedResponseFormat) {
          strippedResponseFormat = true;
          delete requestBody.response_format;
          continue;
        }
        if (requestBody.stream_options && !strippedStreamOptions) {
          strippedStreamOptions = true;
          delete requestBody.stream_options;
          continue;
        }
      }

      if (isQuotaOrAuthFailure(response.status, errorText)) {
        const isBudget =
          response.status === 402 ||
          /credit|quota|billing|insufficient/i.test(errorText);
        if (hasBackupTargets) {
          setTargetCooldown(target.id, AUTH_OR_QUOTA_COOLDOWN_MS);
        }
        throw new AIError(
          isBudget ? "budget_exceeded" : response.status === 429 ? "rate_limited" : "provider_error",
          `${target.provider} (${target.model}) rejected request (${response.status}): ${errorText}`,
          { status: response.status, retryAfterMs, provider: target.provider }
        );
      }

      if (response.status === 429) {
        if (hasBackupTargets) {
          setTargetCooldown(
            target.id,
            Math.min(retryAfterMs ?? RATE_LIMIT_COOLDOWN_MS, AUTH_OR_QUOTA_COOLDOWN_MS)
          );
          throw new AIError(
            "rate_limited",
            `${target.provider} (${target.model}) rate limited (429): ${errorText}`,
            { status: 429, retryAfterMs, provider: target.provider }
          );
        }
        if (attempt < maxRetries && !options?.signal?.aborted) {
          attempt++;
          const backoffMs = retryAfterMs ?? Math.min(500 * 2 ** (attempt - 1), 8_000);
          await sleepWithJitter(backoffMs);
          continue;
        }
        throw new AIError(
          "rate_limited",
          `${target.provider} (${target.model}) rate limited (429): ${errorText}`,
          { status: 429, retryAfterMs, provider: target.provider }
        );
      }

      const isRetryable = response.status >= 500;
      if (isRetryable && attempt < maxRetries && !options?.signal?.aborted) {
        attempt++;
        const backoffMs = hasBackupTargets
          ? 300
          : retryAfterMs ?? Math.min(500 * 2 ** (attempt - 1), 8_000);
        await sleepWithJitter(backoffMs);
        continue;
      }

      if (hasBackupTargets && response.status >= 500) {
        setTargetCooldown(target.id, SHORT_COOLDOWN_MS);
      }

      throw new AIError(
        "provider_error",
        `${target.provider} (${target.model}) API error (${response.status}): ${errorText}`,
        { status: response.status, provider: target.provider }
      );
    } catch (error) {
      if (error instanceof AIError) {
        throw error;
      }
      if (didTimeout()) {
        if (hasBackupTargets) {
          setTargetCooldown(target.id, SHORT_COOLDOWN_MS);
        }
        throw new AIError(
          "timeout",
          `${target.provider} (${target.model}) timed out after ${timeoutMs}ms`,
          { cause: error, provider: target.provider }
        );
      }
      if (options?.signal?.aborted) {
        throw new AIError("timeout", "AI request aborted", {
          cause: error,
          provider: target.provider,
        });
      }
      if (attempt < maxRetries) {
        attempt++;
        await sleepWithJitter(hasBackupTargets ? 250 : 500 * 2 ** (attempt - 1));
        continue;
      }
      if (hasBackupTargets) {
        setTargetCooldown(target.id, SHORT_COOLDOWN_MS);
      }
      throw new AIError(
        "provider_error",
        error instanceof Error
          ? `${target.provider} (${target.model}): ${error.message}`
          : `Network error calling ${target.provider}`,
        { cause: error, provider: target.provider }
      );
    } finally {
      cleanup();
    }
  }
}

function getOrderedConfiguredTargets(options?: ChatCompletionOptions): AIProviderTarget[] {
  const targets = resolveTargets(options);
  if (targets.length === 0) {
    throw new AIError(
      "not_configured",
      "No AI provider API key is configured (set OPENROUTER_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, XAI_API_KEY, or OPENAI_API_KEY)"
    );
  }
  return orderTargetsByCooldown(targets);
}

function buildCombinedFailureError(failures: Array<{ target: AIProviderTarget; error: AIError }>): AIError {
  const last = failures[failures.length - 1];
  const summary = failures
    .map((f) => `${f.target.provider}(${f.target.model}): ${f.error.code}`)
    .join("; ");

  const allRateLimited = failures.every((f) => f.error.code === "rate_limited");
  const allTimeout = failures.every((f) => f.error.code === "timeout");
  const allBudget = failures.every((f) => f.error.code === "budget_exceeded");
  const code: AIErrorCode = allRateLimited
    ? "rate_limited"
    : allTimeout
      ? "timeout"
      : allBudget
        ? "budget_exceeded"
        : last.error.code;

  return new AIError(
    code,
    failures.length === 1
      ? last.error.message
      : `All ${failures.length} AI provider targets failed [${summary}]. Last error: ${last.error.message}`,
    {
      status: last.error.status,
      retryAfterMs: last.error.retryAfterMs,
      provider: last.target.provider,
      cause: last.error,
    }
  );
}

function buildCompletionBody(
  messages: ChatMessage[],
  options?: ChatCompletionOptions,
  stream = false
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    messages,
    temperature: options?.temperature ?? 0.3,
    max_tokens: options?.maxTokens ?? 1024,
  };
  if (stream) {
    body.stream = true;
    body.stream_options = { include_usage: true };
  }
  if (options?.tools && options.tools.length > 0) {
    body.tools = options.tools;
    body.tool_choice = options.toolChoice ?? "auto";
  }
  if (options?.responseFormat && !stream) {
    body.response_format = options.responseFormat;
  }
  return body;
}

async function executeTargetCompletion(
  target: AIProviderTarget,
  messages: ChatMessage[],
  options: ChatCompletionOptions | undefined,
  hasBackupTargets: boolean
): Promise<ChatCompletionToolResult> {
  const startedAt = Date.now();
  const body = buildCompletionBody(messages, options, false);
  const response = await fetchProviderTarget(target, body, options, hasBackupTargets);

  const data = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: AIToolCall[];
      };
      finish_reason?: string | null;
    }>;
    usage?: unknown;
  };

  if (!data.choices || data.choices.length === 0) {
    throw new AIError(
      "provider_error",
      `No response choices from ${target.provider} (${target.model})`,
      { provider: target.provider }
    );
  }

  const choice = data.choices[0];
  const content = choice.message?.content ?? null;
  const toolCalls = Array.isArray(choice.message?.tool_calls)
    ? choice.message.tool_calls
    : [];

  if ((!options?.tools || options.tools.length === 0) && toolCalls.length === 0 && !content?.trim()) {
    throw new AIError(
      "invalid_output",
      `Empty completion content from ${target.provider} (${target.model})`,
      { provider: target.provider }
    );
  }

  const usage = normalizeUsage(data.usage);
  const durationMs = Date.now() - startedAt;

  console.info(
    JSON.stringify({
      event: "ai.completion",
      provider: target.provider,
      model: target.model,
      durationMs,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      finishReason: choice.finish_reason ?? null,
    })
  );

  return {
    content,
    toolCalls,
    finishReason: choice.finish_reason ?? null,
    usage,
    model: target.model,
    provider: target.provider,
  };
}

export async function chatCompletionWithTools(
  messages: ChatMessage[],
  options?: ChatCompletionOptions
): Promise<ChatCompletionToolResult> {
  const targets = getOrderedConfiguredTargets(options);
  const failures: Array<{ target: AIProviderTarget; error: AIError }> = [];

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const hasBackupTargets = i < targets.length - 1;
    try {
      return await executeTargetCompletion(target, messages, options, hasBackupTargets);
    } catch (err) {
      const aiErr =
        err instanceof AIError
          ? err
          : new AIError("provider_error", err instanceof Error ? err.message : "Unknown error", {
              cause: err,
              provider: target.provider,
            });
      if (options?.signal?.aborted) {
        throw aiErr;
      }
      failures.push({ target, error: aiErr });
      if (hasBackupTargets) {
        const nextTarget = targets[i + 1];
        console.warn(
          JSON.stringify({
            event: "ai.failover",
            fromProvider: target.provider,
            fromModel: target.model,
            toProvider: nextTarget.provider,
            toModel: nextTarget.model,
            code: aiErr.code,
            status: aiErr.status ?? null,
          })
        );
      }
    }
  }

  throw buildCombinedFailureError(failures);
}

export async function chatCompletion(
  messages: ChatMessage[],
  options?: ChatCompletionOptions
): Promise<string> {
  const res = await chatCompletionWithTools(messages, options);
  return res.content ?? "";
}

export async function* streamChatCompletion(
  messages: ChatMessage[],
  options?: ChatCompletionOptions
): AsyncGenerator<AIStreamEvent> {
  const targets = getOrderedConfiguredTargets(options);
  const body = buildCompletionBody(messages, options, true);
  const failures: Array<{ target: AIProviderTarget; error: AIError }> = [];

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const hasBackupTargets = i < targets.length - 1;
    let yieldedAny = false;

    try {
      const response = await fetchProviderTarget(target, body, options, hasBackupTargets);
      if (!response.body) {
        throw new AIError(
          "provider_error",
          `${target.provider} (${target.model}) streaming response had no body`,
          { provider: target.provider }
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let lastFinishReason: string | null = null;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith(":")) continue;
            if (!trimmed.startsWith("data:")) continue;

            const payload = trimmed.slice(5).trim();
            if (payload === "[DONE]") {
              yield { type: "done", finishReason: lastFinishReason };
              return;
            }

            let chunk: {
              choices?: Array<{
                delta?: {
                  content?: string | null;
                  tool_calls?: Array<{
                    index?: number;
                    id?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
                finish_reason?: string | null;
              }>;
              usage?: unknown;
            };
            try {
              chunk = JSON.parse(payload);
            } catch {
              continue;
            }

            if (chunk.usage) {
              yield { type: "usage", usage: normalizeUsage(chunk.usage) };
            }

            const choice = chunk.choices?.[0];
            if (!choice) continue;
            if (choice.finish_reason) {
              lastFinishReason = choice.finish_reason;
            }

            const delta = choice.delta;
            if (delta?.content) {
              yieldedAny = true;
              yield { type: "text_delta", text: delta.content };
            }
            if (Array.isArray(delta?.tool_calls)) {
              for (const tc of delta.tool_calls) {
                yieldedAny = true;
                yield {
                  type: "tool_call_delta",
                  index: tc.index ?? 0,
                  id: tc.id,
                  name: tc.function?.name,
                  argumentsDelta: tc.function?.arguments,
                };
              }
            }
          }
        }
        yield { type: "done", finishReason: lastFinishReason };
        return;
      } finally {
        reader.releaseLock();
      }
    } catch (err) {
      const aiErr =
        err instanceof AIError
          ? err
          : new AIError("provider_error", err instanceof Error ? err.message : "Stream error", {
              cause: err,
              provider: target.provider,
            });
      if (yieldedAny || options?.signal?.aborted) {
        throw aiErr;
      }
      failures.push({ target, error: aiErr });
      if (hasBackupTargets) {
        const nextTarget = targets[i + 1];
        console.warn(
          JSON.stringify({
            event: "ai.stream_failover",
            fromProvider: target.provider,
            fromModel: target.model,
            toProvider: nextTarget.provider,
            toModel: nextTarget.model,
            code: aiErr.code,
          })
        );
      }
    }
  }

  throw buildCombinedFailureError(failures);
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fence ? fence[1].trim() : trimmed;
}

export async function chatCompletionWithFallback<T>(
  messages: ChatMessage[],
  validator: (raw: string) => T,
  options?: ChatCompletionOptions
): Promise<{
  data: T;
  usage: TokenUsage;
  model: string;
  provider: AIProviderName;
}> {
  const targets = getOrderedConfiguredTargets(options);
  const failures: Array<{ target: AIProviderTarget; error: AIError }> = [];
  const repairPrompt =
    options?.repairPrompt ??
    "Your previous response was not valid JSON matching the required schema. Return ONLY valid JSON with no markdown fences or commentary.";

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const hasBackupTargets = i < targets.length - 1;

    try {
      const first = await executeTargetCompletion(target, messages, options, hasBackupTargets);
      let totalUsage = { ...first.usage };

      if (first.content) {
        try {
          const data = validator(first.content);
          return {
            data,
            usage: totalUsage,
            model: first.model,
            provider: target.provider,
          };
        } catch {
          // Fall through to one repair retry on this target
        }
      }

      const repairMessages: ChatMessage[] = [
        ...messages,
        { role: "assistant", content: first.content ?? "" },
        { role: "user", content: repairPrompt },
      ];

      const second = await executeTargetCompletion(
        target,
        repairMessages,
        options,
        hasBackupTargets
      );
      totalUsage = {
        promptTokens: totalUsage.promptTokens + second.usage.promptTokens,
        completionTokens: totalUsage.completionTokens + second.usage.completionTokens,
        totalTokens: totalUsage.totalTokens + second.usage.totalTokens,
      };

      if (second.content) {
        try {
          const data = validator(second.content);
          return {
            data,
            usage: totalUsage,
            model: second.model,
            provider: target.provider,
          };
        } catch (validationErr) {
          throw new AIError(
            "invalid_output",
            `${target.provider} (${target.model}) failed output validation after repair retry: ${
              validationErr instanceof Error ? validationErr.message : "Invalid output"
            }`,
            { cause: validationErr, provider: target.provider }
          );
        }
      }

      throw new AIError(
        "invalid_output",
        `${target.provider} (${target.model}) returned empty output on repair retry`,
        { provider: target.provider }
      );
    } catch (err) {
      const aiErr =
        err instanceof AIError
          ? err
          : new AIError("provider_error", err instanceof Error ? err.message : "Unknown error", {
              cause: err,
              provider: target.provider,
            });
      if (options?.signal?.aborted) {
        throw aiErr;
      }
      failures.push({ target, error: aiErr });
      if (hasBackupTargets) {
        const nextTarget = targets[i + 1];
        console.warn(
          JSON.stringify({
            event: "ai.failover",
            fromProvider: target.provider,
            fromModel: target.model,
            toProvider: nextTarget.provider,
            toModel: nextTarget.model,
            code: aiErr.code,
            status: aiErr.status ?? null,
          })
        );
      }
    }
  }

  throw buildCombinedFailureError(failures);
}

export async function chatCompletionJson<T>(
  messages: ChatMessage[],
  schema: z.ZodType<T>,
  options?: ChatCompletionOptions
): Promise<{ data: T; usage: TokenUsage }> {
  const result = await chatCompletionWithFallback(
    messages,
    (raw) => {
      const cleaned = stripJsonFences(raw);
      const parsedJson = JSON.parse(cleaned);
      const check = schema.safeParse(parsedJson);
      if (!check.success) {
        throw new Error(check.error.message);
      }
      return check.data;
    },
    {
      ...options,
      responseFormat: options?.responseFormat ?? { type: "json_object" },
    }
  );

  return { data: result.data, usage: result.usage };
}

export async function tryAI<T>(fn: () => Promise<T>, context: string): Promise<AIResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (error) {
    const code = error instanceof AIError ? error.code : "provider_error";
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error(`AI call failed (${context}, code=${code}):`, message);
    return {
      ok: false,
      code,
      error: `AI temporarily unavailable (${context}). Please try again later.`,
    };
  }
}

export async function askAI(
  messages: ChatMessage[],
  context: string,
  options?: ChatCompletionOptions
): Promise<AIResult<string>> {
  return tryAI(() => chatCompletion(messages, options), context);
}

export async function checkAIAvailability(): Promise<{
  configured: boolean;
  available: boolean;
  model: string;
  providers?: Array<{ provider: AIProviderName; models: string[] }>;
}> {
  const providers = getConfiguredAIProviders();
  const model = providers[0]?.models[0] ?? getAssistantModel();
  if (providers.length === 0) {
    return { configured: false, available: false, model, providers };
  }

  try {
    const res = await chatCompletionWithTools(
      [{ role: "user", content: "Reply with OK" }],
      { maxTokens: 5, temperature: 0, tier: "fast", timeoutMs: 8000 }
    );
    return {
      configured: true,
      available: (res.content ?? "").trim().length > 0,
      model: res.model,
      providers,
    };
  } catch {
    return { configured: true, available: false, model, providers };
  }
}
