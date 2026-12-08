import { afterEach, describe, expect, it, vi } from 'vitest';
import { chat, LlmError, PROVIDERS, parseJsonReply } from '../src/llm/client.js';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function completion(content: string, usage?: Record<string, number>): unknown {
  return {
    choices: [{ message: { role: 'assistant', content } }],
    ...(usage ? { usage } : {}),
  };
}

const base = {
  baseURL: 'https://llm.test/v1',
  apiKey: 'sk-test',
  model: 'test-model',
  messages: [{ role: 'user' as const, content: 'Hello' }],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('PROVIDERS', () => {
  it('exposes presets with expected values', () => {
    expect(PROVIDERS.agnes.baseURL).toBe('https://apihub.agnes-ai.com/v1');
    expect(PROVIDERS.agnes.model).toBe('agnes-3.0-flash');
    expect(PROVIDERS.agnes.env).toBe('AGNES_API_KEY');
    expect(PROVIDERS.openrouter.baseURL).toBe('https://openrouter.ai/api/v1');
    expect(PROVIDERS.openrouter.model).toBeNull();
    expect(PROVIDERS.openrouter.env).toBe('OPENROUTER_API_KEY');
    expect(PROVIDERS['openai-compatible'].env).toBe('ANYTOX_API_KEY');
  });
});

describe('chat', () => {
  it('posts to /chat/completions and returns text and usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        completion('{"v":1,"title":"T","sections":[]}', {
          prompt_tokens: 3,
          completion_tokens: 4,
          total_tokens: 7,
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await chat({
      ...base,
      baseURL: 'https://llm.test/v1/',
      temperature: 0.2,
      maxTokens: 100,
      jsonMode: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://llm.test/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer sk-test',
    });

    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: 'test-model',
      temperature: 0.2,
      max_tokens: 100,
      response_format: { type: 'json_object' },
    });

    expect(JSON.parse(result.text)).toEqual({ v: 1, title: 'T', sections: [] });
    expect(result.usage).toEqual({ promptTokens: 3, completionTokens: 4, totalTokens: 7 });
  });

  it('strips fences and leading prose from replies', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(completion('Here is the result:\n```json\n{"ok":true,"items":[1,2]}\n```\nDone.')),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await chat(base);

    expect(JSON.parse(result.text)).toEqual({ ok: true, items: [1, 2] });
    expect(parseJsonReply(result.text)).toEqual({ ok: true, items: [1, 2] });
  });

  it('retries once on 429 and honors Retry-After', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429, headers: { 'retry-after': '1' } }))
      .mockResolvedValueOnce(jsonResponse(completion('{"v":1,"title":"T","sections":[]}')));
    vi.stubGlobal('fetch', fetchMock);

    const promise = chat(base);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const result = await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(result.text)).toEqual({ v: 1, title: 'T', sections: [] });
  });

  it('times out after 120 seconds', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const promise = chat(base);
    const assertion = expect(promise).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(120_000);
    await assertion;
  });

  it('redacts the API key and truncates error bodies', async () => {
    const key = 'placeholder-token-for-tests';
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(`${key} ${'x'.repeat(400)}`, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);

    const error = await chat({ ...base, apiKey: key }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(LlmError);
    const llmError = error as LlmError;
    expect(llmError.status).toBe(401);
    expect(llmError.message).toMatch(/^LLM request failed \(401\)/);
    expect(llmError.message).not.toContain(key);
    expect(llmError.message).toContain('[REDACTED]');
    expect(llmError.message.length).toBeLessThan(400);
  });

  it('honors an HTTP-date Retry-After and stops after the second server error', async () => {
    vi.useFakeTimers();
    const retryAfter = new Date(Date.now() + 5_000).toUTCString();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('busy', { status: 503, headers: { 'retry-after': retryAfter } }))
      .mockResolvedValueOnce(new Response('still busy', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);

    const promise = chat(base);
    const assertion = expect(promise).rejects.toMatchObject({ status: 500 });
    await vi.advanceTimersByTimeAsync(5_000);
    await assertion;

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to the default backoff for an invalid Retry-After', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429, headers: { 'retry-after': 'later' } }))
      .mockResolvedValueOnce(jsonResponse(completion('{"ok":true}')));
    vi.stubGlobal('fetch', fetchMock);

    const promise = chat(base);
    await vi.advanceTimersByTimeAsync(2_000);
    const result = await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(result.text)).toEqual({ ok: true });
  });

  it('reads array content and partial usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: '{"ok":' },
                { type: 'text', text: 'true}' },
                { type: 'image' },
                { type: 'text' },
              ],
            },
          },
        ],
        usage: { total_tokens: 9 },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await chat(base);

    expect(JSON.parse(result.text)).toEqual({ ok: true });
    expect(result.usage).toEqual({
      promptTokens: undefined,
      completionTokens: undefined,
      totalTokens: 9,
    });
  });

  it('omits usage when every counter is missing', async () => {
    const body = { ...(completion('{"ok":true}') as Record<string, unknown>), usage: {} };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(body)));

    const result = await chat(base);

    expect(result.usage).toBeUndefined();
  });

  it('rejects malformed completion payloads', async () => {
    const bodies = [
      [],
      { choices: [] },
      { choices: [null] },
      { choices: [{ message: {} }] },
      { choices: [{ message: { content: 42 } }] },
      { choices: [{ message: { content: [] } }] },
    ];
    const messages = [
      'Response was not a JSON object',
      'Response missing choices',
      'Response missing message',
      'Response missing message content',
      'Response missing message content',
      'Response missing message content',
    ];

    for (const [index, body] of bodies.entries()) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(body)));
      await expect(chat(base)).rejects.toThrow(messages[index]);
    }
  });

  it('maps aborted requests and non-Error failures to LlmError', async () => {
    const controller = new AbortController();
    controller.abort();
    const abortedFetch = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.signal?.aborted === true) {
        const error = new Error('aborted');
        error.name = 'AbortError';
        return Promise.reject(error);
      }
      return Promise.resolve(jsonResponse(completion('{"ok":true}')));
    });
    vi.stubGlobal('fetch', abortedFetch);
    await expect(chat({ ...base, signal: controller.signal })).rejects.toThrow(
      /request was aborted/i,
    );

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue('network down'));
    await expect(chat(base)).rejects.toThrow('network down');
  });
});
