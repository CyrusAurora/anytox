import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiEdit, EditError } from '../src/llm/edit.js';
import { validate } from '../src/schema.js';
import type { Doc } from '../src/schema.js';

const cfg = {
  baseURL: 'https://llm.test/v1',
  apiKey: 'sk-test',
  model: 'test-model',
};

const doc: Doc = { v: 1, title: 'Old', sections: [] };

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function completion(content: unknown): unknown {
  return {
    choices: [{ message: { role: 'assistant', content: JSON.stringify(content) } }],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('aiEdit', () => {
  it('repairs once after a rejected patch', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion([{ op: 'replace', path: '/missing', value: 'X' }])))
      .mockResolvedValueOnce(jsonResponse(completion([{ op: 'replace', path: '/title', value: 'New' }])));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiEdit(doc, 'Rename the title', cfg);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.attempts).toBe(2);
    expect(result.doc.title).toBe('New');
    expect(result.ops).toEqual([{ op: 'replace', path: '/title', value: 'New' }]);
    expect(validate(result.doc)).toEqual([]);
    expect(doc.title).toBe('Old');
  });

  it('throws with issues when the repair patch is still invalid', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion([{ op: 'remove', path: '/missing' }])))
      .mockResolvedValueOnce(jsonResponse(completion([{ op: 'remove', path: '/also-missing' }])));
    vi.stubGlobal('fetch', fetchMock);

    const error = await aiEdit(doc, 'Remove something', cfg).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(EditError);
    expect((error as EditError).issues.length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
