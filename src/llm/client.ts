export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatOptions {
  baseURL: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  jsonMode?: boolean;
}

export interface ChatUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface ChatResult {
  text: string;
  usage?: ChatUsage;
}

export interface ProviderPreset {
  baseURL?: string;
  model?: string | null;
  env: string;
}

export const PROVIDERS = {
  agnes: {
    baseURL: 'https://apihub.agnes-ai.com/v1',
    model: 'agnes-3.0-flash',
    env: 'AGNES_API_KEY',
  },
  openrouter: {
    baseURL: 'https://openrouter.ai/api/v1',
    model: null,
    env: 'OPENROUTER_API_KEY',
  },
  'openai-compatible': {
    env: 'ANYTOX_API_KEY',
  },
} as const satisfies Record<string, ProviderPreset>;

export type ProviderName = keyof typeof PROVIDERS;

export class LlmError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
  }
}

const TIMEOUT_MS = 120_000;
const RETRY_BACKOFF_MS = 2_000;
const MAX_RETRY_AFTER_MS = 20_000;

function redact(text: string, secret: string): string {
  if (secret === '') return text;
  return text.split(secret).join('[REDACTED]');
}

function truncate(text: string, limit = 300): string {
  const value = text.trim();
  return value.length > limit ? `${value.slice(0, limit)}...` : value;
}

function matchingEnd(text: string, start: number): number {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    else if (char === '{') stack.push('}');
    else if (char === '[') stack.push(']');
    else if (char === '}' || char === ']') {
      if (stack.pop() !== char) return -1;
      if (stack.length === 0) return index;
    }
  }

  return -1;
}

export function extractJson(raw: string): string {
  const cleaned = raw.replace(/```[^\n]*\n?/g, '');

  for (let index = 0; index < cleaned.length; index += 1) {
    const char = cleaned[index];
    if (char !== '{' && char !== '[') continue;

    const end = matchingEnd(cleaned, index);
    if (end === -1) continue;

    const candidate = cleaned.slice(index, end + 1);
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      index = end;
    }
  }

  throw new LlmError('Response did not contain valid JSON');
}

export function parseJsonReply(raw: string): unknown {
  return JSON.parse(extractJson(raw)) as unknown;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(header: string | null): number {
  if (header === null) return RETRY_BACKOFF_MS;

  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }

  const date = Date.parse(header);
  if (!Number.isNaN(date)) {
    const delta = date - Date.now();
    if (delta > 0) return Math.min(delta, MAX_RETRY_AFTER_MS);
  }

  return RETRY_BACKOFF_MS;
}

interface Timeout {
  signal: AbortSignal;
  timedOut: () => boolean;
  clear: () => void;
}

function withTimeout(signal: AbortSignal | undefined, ms: number): Timeout {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ms);

  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    clear: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function messageText(data: unknown): string {
  if (!isRecord(data)) throw new LlmError('Response was not a JSON object');

  const choices = data.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new LlmError('Response missing choices');
  }

  const first = choices[0];
  if (!isRecord(first) || !isRecord(first.message)) {
    throw new LlmError('Response missing message');
  }

  const content = first.message.content;
  if (typeof content === 'string') return content;

  if (Array.isArray(content)) {
    const parts = content
      .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
      .join('');
    if (parts !== '') return parts;
  }

  throw new LlmError('Response missing message content');
}

function readUsage(data: unknown): ChatUsage | undefined {
  if (!isRecord(data) || !isRecord(data.usage)) return undefined;

  const usage = data.usage;
  const pick = (key: string): number | undefined =>
    typeof usage[key] === 'number' ? usage[key] : undefined;

  const result: ChatUsage = {
    promptTokens: pick('prompt_tokens'),
    completionTokens: pick('completion_tokens'),
    totalTokens: pick('total_tokens'),
  };

  if (
    result.promptTokens === undefined &&
    result.completionTokens === undefined &&
    result.totalTokens === undefined
  ) {
    return undefined;
  }

  return result;
}

export async function chat(options: ChatOptions): Promise<ChatResult> {
  const { baseURL, apiKey, model, messages, temperature, maxTokens, signal, jsonMode } = options;
  const url = `${baseURL.replace(/\/+$/, '')}/chat/completions`;

  const body: Record<string, unknown> = { model, messages };
  if (temperature !== undefined) body.temperature = temperature;
  if (maxTokens !== undefined) body.max_tokens = maxTokens;
  if (jsonMode) body.response_format = { type: 'json_object' };

  let attempt = 0;

  for (;;) {
    const timeout = withTimeout(signal, TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: timeout.signal,
      });

      if (!response.ok) {
        const raw = await response.text().catch(() => '');

        if ((response.status === 429 || response.status >= 500) && attempt < 1) {
          const delay = retryDelayMs(response.headers.get('retry-after'));
          timeout.clear();
          attempt += 1;
          await sleep(delay);
          continue;
        }

        throw new LlmError(
          `LLM request failed (${response.status}): ${redact(truncate(raw), apiKey)}`,
          response.status,
        );
      }

      const raw = await response.text();
      let data: unknown;
      try {
        data = JSON.parse(raw) as unknown;
      } catch {
        throw new LlmError(`LLM response was not JSON: ${redact(truncate(raw), apiKey)}`);
      }

      return {
        text: extractJson(messageText(data)),
        usage: readUsage(data),
      };
    } catch (error) {
      if (error instanceof LlmError) throw error;
      if (timeout.timedOut()) {
        throw new LlmError(`LLM request timed out after ${TIMEOUT_MS / 1000}s`);
      }
      if (isAbortError(error)) throw new LlmError('LLM request was aborted');
      throw new LlmError(`LLM request failed: ${redact(errorMessage(error), apiKey)}`);
    } finally {
      timeout.clear();
    }
  }
}
