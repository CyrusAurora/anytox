// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHtml } from '../src/render/index.js';
import type { Doc } from '../src/schema.js';

function tableDoc(): Doc {
  return {
    v: 1,
    title: 'Table',
    sections: [
      {
        id: 's1',
        heading: 'Rows',
        blocks: [
          { t: 'p', text: 'Intro' },
          {
            t: 'table',
            id: 't1',
            cols: ['name', 'value'],
            rows: Array.from({ length: 14 }, (_value, index) => [`Row ${index + 1}`, index + 1]),
          },
        ],
      },
    ],
  };
}

function install(html: string): void {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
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

function field(path: string): HTMLElement {
  const element = Array.from(document.querySelectorAll<HTMLElement>('[data-path]')).find(
    (candidate) => candidate.dataset.path === path,
  );
  expect(element, `missing ${path}`).toBeDefined();
  return element as HTMLElement;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('deck and page re-render state', () => {
  it('keeps an open table and the focused field after an edit re-render', async () => {
    window.history.replaceState(null, '', '/');
    install(renderHtml(tableDoc(), { runtime: '/*runtime*/', generator: 'Test' }));
    vi.resetModules();
    await import('../src/runtime/main.js');

    document.dispatchEvent(new CustomEvent('anytox:edit', { detail: { editing: true } }));
    const details = document.querySelector<HTMLDetailsElement>('.ax-more');
    expect(details).not.toBeNull();
    if (details !== null) {
      details.open = true;
    }

    const path = '/sections/0/blocks/1/rows/0/1';
    field(path).focus();

    const api = (
      window as unknown as { anytox: { getDoc: () => Doc; setDoc: (doc: Doc) => void } }
    ).anytox;
    api.setDoc({ ...api.getDoc(), title: 'Changed' });

    expect(document.title).toBe('Changed');
    expect(document.querySelector<HTMLDetailsElement>('.ax-more')?.open).toBe(true);
    expect(document.activeElement?.getAttribute('data-path')).toBe(path);
  });
});
