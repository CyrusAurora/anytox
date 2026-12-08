// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { renderHtml } from '../src/render/index.js';
import type { Doc } from '../src/schema.js';

interface AnytoxApi {
  getDoc: () => Doc;
  setDoc: (doc: Doc) => void;
}

function sampleDoc(): Doc {
  return {
    v: 1,
    title: 'Runtime Doc',
    subtitle: 'A browser test',
    lang: 'en',
    theme: 'paper',
    sections: [
      {
        id: 's1',
        heading: 'First',
        blocks: [
          { t: 'p', text: 'One' },
          {
            t: 'table',
            id: 't1',
            cols: ['name', 'value'],
            rows: [
              ['A', 1],
              ['B', 2],
            ],
          },
          { t: 'chart', type: 'bar', from: 't1', x: 'name', y: ['value'] },
        ],
      },
      { id: 's2', heading: 'Second', blocks: [{ t: 'p', text: 'Two' }] },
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

function api(): AnytoxApi {
  const value = (window as Window & { anytox?: AnytoxApi }).anytox;
  expect(value).toBeDefined();
  return value as AnytoxApi;
}

function key(keyValue: string): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: keyValue, bubbles: true }));
}

function click(selector: string): void {
  const element = document.querySelector<HTMLElement>(selector);
  expect(element, `missing ${selector}`).not.toBeNull();
  element?.click();
}

function docFromHtml(html: string): Doc {
  const match = /<script type="application\/json" id="anytox-doc">([\s\S]*?)<\/script>/.exec(html);
  expect(match).not.toBeNull();
  return JSON.parse(match?.[1] ?? '{}') as Doc;
}

describe('browser runtime', () => {
  it('boots, navigates the deck, switches theme, and saves the store document', async () => {
    window.history.replaceState(null, '', '/');
    install(renderHtml(sampleDoc(), { runtime: '/*runtime*/', generator: 'Test' }));
    vi.resetModules();
    await import('../src/runtime/main.js');

    expect(document.documentElement.dataset.view).toBe('page');
    expect(document.querySelector('.ax-chart[data-path="/sections/0/blocks/2"]')).not.toBeNull();

    key('p');
    expect(document.documentElement.dataset.view).toBe('deck');
    expect(document.querySelector('.ax-counter')?.textContent).toBe('1 / 3');

    key('ArrowRight');
    expect(document.querySelector('.ax-counter')?.textContent).toBe('2 / 3');
    expect(document.querySelectorAll('.ax-slide.is-current')).toHaveLength(1);

    key('p');
    expect(document.documentElement.dataset.view).toBe('page');

    click('[data-action="theme"]');
    click('[data-theme-choice="ink"]');
    expect(document.documentElement.dataset.theme).toBe('ink');
    expect(api().getDoc().theme).toBe('ink');

    let captured: Blob | null = null;
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
      captured = blob as Blob;
      return 'blob:test';
    });
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    click('[data-action="save"]');
    await vi.waitFor(() => {
      expect(captured).not.toBeNull();
    });
    const saved = await (captured as unknown as Blob).text();

    expect(docFromHtml(saved)).toEqual(api().getDoc());
    expect(document.querySelector('.ax-toast')?.textContent).toBe('Saved');

    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
  });
});
