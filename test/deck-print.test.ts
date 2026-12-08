// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { BASE_CSS } from '../src/render/styles.js';
import { renderHtml } from '../src/render/index.js';
import type { Doc } from '../src/schema.js';

const DOC: Doc = {
  v: 1,
  title: 'Print Deck',
  lang: 'en',
  sections: [
    { id: 's1', heading: 'First', blocks: [{ t: 'p', text: 'One' }] },
    { id: 's2', heading: 'Second', blocks: [{ t: 'p', text: 'Two' }] },
  ],
};

async function boot(search: string): Promise<void> {
  window.history.replaceState(null, '', `/${search}`);
  const parsed = new DOMParser().parseFromString(
    renderHtml(DOC, { runtime: '/*runtime*/', generator: 'Test' }),
    'text/html',
  );
  for (const name of ['lang', 'data-theme', 'data-view', 'data-mode', 'data-print']) {
    const value = parsed.documentElement.getAttribute(name);
    if (value === null) {
      document.documentElement.removeAttribute(name);
    } else {
      document.documentElement.setAttribute(name, value);
    }
  }
  document.head.innerHTML = parsed.head.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
  vi.resetModules();
  await import('../src/runtime/main.js');
}

describe('deck print mode', () => {
  it('uses the named 1280 by 720 page and shows every slide', () => {
    expect(BASE_CSS).toContain('@page ax-deck{size:1280px 720px;margin:0}');
    expect(BASE_CSS).toContain('html[data-print=deck] .ax-slide{');
    expect(BASE_CSS).toContain('page:ax-deck');
    expect(BASE_CSS).toContain('break-after:page');
    expect(BASE_CSS).toContain('html[data-print=deck] .ax-slide.is-next');
  });

  it('switches the runtime to deck print mode for ?print=deck', async () => {
    await boot('?print=deck');

    expect(document.documentElement.dataset.print).toBe('deck');
    expect(document.documentElement.dataset.view).toBe('deck');
    const style = document.querySelector('style[data-anytox-print]');
    expect(style?.textContent).toContain('@page{size:1280px 720px;margin:0}');
  });

  it('stays in the page view without the print parameter', async () => {
    await boot('');

    expect(document.documentElement.dataset.print).toBeUndefined();
    expect(document.documentElement.dataset.view).toBe('page');
  });
});
