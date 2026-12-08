// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHtml } from '../src/render/index.js';
import type { Doc } from '../src/schema.js';

interface AnytoxApi {
  getDoc: () => Doc;
  setDoc: (doc: Doc) => void;
}

function sampleDoc(): Doc {
  return {
    v: 1,
    title: 'Embedded Doc',
    lang: 'en',
    theme: 'paper',
    sections: [{ id: 's1', heading: 'First', blocks: [{ t: 'p', text: 'One' }] }],
  };
}

function install(): void {
  const parsed = new DOMParser().parseFromString(
    renderHtml(sampleDoc(), { runtime: '/*runtime*/', generator: 'Test' }),
    'text/html',
  );
  for (const name of ['lang', 'data-theme', 'data-view', 'data-mode']) {
    const value = parsed.documentElement.getAttribute(name);
    if (value === null) {
      document.documentElement.removeAttribute(name);
    } else {
      document.documentElement.setAttribute(name, value);
    }
  }
  document.head.innerHTML = parsed.head.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
}

async function boot(): Promise<AnytoxApi> {
  window.history.replaceState(null, '', '/');
  install();
  vi.resetModules();
  await import('../src/runtime/main.js');
  const value = (window as Window & { anytox?: AnytoxApi }).anytox;
  expect(value).toBeDefined();
  return value as AnytoxApi;
}

function waitForPost(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 200);
  });
}

afterEach(() => {
  Object.defineProperty(window, 'parent', { configurable: true, value: window });
});

describe('embedded runtime', () => {
  it('posts the current document to the parent after a store change', async () => {
    const postMessage = vi.fn();
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage },
    });

    const runtime = await boot();
    runtime.setDoc({ ...runtime.getDoc(), theme: 'ink' });
    await waitForPost();

    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'anytox:doc', doc: expect.objectContaining({ theme: 'ink' }) },
      '*',
    );
  });

  it('does not post when it is not embedded', async () => {
    Object.defineProperty(window, 'parent', { configurable: true, value: window });
    const postMessage = vi.spyOn(window, 'postMessage');

    const runtime = await boot();
    runtime.setDoc({ ...runtime.getDoc(), theme: 'studio' });
    await waitForPost();

    expect(postMessage).not.toHaveBeenCalled();
    postMessage.mockRestore();
  });
});
