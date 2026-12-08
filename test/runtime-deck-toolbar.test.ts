// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHtml } from '../src/render/index.js';
import type { Doc } from '../src/schema.js';

function deckDoc(): Doc {
  return {
    v: 1,
    title: 'Deck',
    view: 'deck',
    sections: [{ id: 's1', heading: 'One', blocks: [{ t: 'p', text: 'A' }] }],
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

function pointerMove(clientY: number): void {
  const event = new Event('pointermove') as PointerEvent;
  Object.defineProperty(event, 'clientY', { value: clientY });
  window.dispatchEvent(event);
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('deck toolbar idle', () => {
  it('hides after idle and wakes near the top or on a non-navigation key', async () => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/');
    install(renderHtml(deckDoc(), { runtime: '/*runtime*/', generator: 'Test' }));
    vi.resetModules();
    await import('../src/runtime/main.js');

    const toolbar = document.querySelector<HTMLElement>('.ax-toolbar');
    expect(toolbar).not.toBeNull();
    expect(toolbar?.classList.contains('is-deck-idle')).toBe(false);

    vi.advanceTimersByTime(1500);
    expect(toolbar?.classList.contains('is-deck-idle')).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(toolbar?.classList.contains('is-deck-idle')).toBe(true);

    pointerMove(20);
    expect(toolbar?.classList.contains('is-deck-idle')).toBe(false);

    pointerMove(300);
    vi.advanceTimersByTime(1400);
    expect(toolbar?.classList.contains('is-deck-idle')).toBe(false);
    vi.advanceTimersByTime(100);
    expect(toolbar?.classList.contains('is-deck-idle')).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    expect(toolbar?.classList.contains('is-deck-idle')).toBe(false);
  });
});
