// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../src/runtime/state.js';
import { mountToolbar } from '../src/runtime/toolbar.js';
import type { Doc } from '../src/schema.js';

function mount(): {
  element: HTMLElement;
  destroy: () => void;
  store: ReturnType<typeof createStore<Doc>>;
  toggleView: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
} {
  const store = createStore<Doc>({ v: 1, title: 'Toolbar', sections: [] });
  const toggleView = vi.fn();
  const save = vi.fn();
  const controller = mountToolbar({
    store,
    getView: () => 'page',
    toggleView,
    toggleEdit: vi.fn(),
    isEditing: () => false,
    save,
    exportMarkdown: vi.fn(),
    exportJson: vi.fn(),
    print: vi.fn(),
  });
  return { element: controller.element, destroy: controller.destroy, store, toggleView, save };
}

function moreButton(element: HTMLElement): HTMLButtonElement {
  const button = element.querySelector<HTMLButtonElement>('[data-action="more"]');
  expect(button).not.toBeNull();
  return button as HTMLButtonElement;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('theme swatches', () => {
  it('renders all six themes with accessible names and arrow navigation', () => {
    const { element, destroy } = mount();
    element.querySelector<HTMLButtonElement>('[data-action="theme"]')?.click();

    const swatches = Array.from(element.querySelectorAll<HTMLButtonElement>('.ax-swatch'));
    expect(swatches).toHaveLength(6);
    expect(swatches.map((swatch) => swatch.title)).toEqual([
      'Paper',
      'Ink',
      'Studio',
      'Sage',
      'Mono',
      'Dusk',
    ]);
    expect(swatches.map((swatch) => swatch.getAttribute('aria-label'))).toEqual([
      'Paper',
      'Ink',
      'Studio',
      'Sage',
      'Mono',
      'Dusk',
    ]);
    expect(
      swatches.map((swatch) => swatch.querySelector('.ax-swatch-name')?.textContent),
    ).toEqual(['Paper', 'Ink', 'Studio', 'Sage', 'Mono', 'Dusk']);
    expect(swatches[0].getAttribute('aria-pressed')).toBe('true');
    expect(swatches[1].getAttribute('aria-pressed')).toBe('false');

    const circle = swatches[0].querySelector<HTMLElement>('.ax-swatch-circle');
    expect(circle?.style.getPropertyValue('--sw-bg-light')).toBe('#faf8f3');
    expect(circle?.style.getPropertyValue('--sw-bg-dark')).toBe('#171512');
    expect(circle?.style.getPropertyValue('--sw-accent-light')).toBe('#b4442c');
    expect(circle?.style.getPropertyValue('--sw-accent-dark')).toBe('#e2775c');

    swatches[0].focus();
    swatches[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(swatches[1]);

    swatches[5].focus();
    swatches[5].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(swatches[0]);

    destroy();
  });
});

describe('mobile toolbar sheet', () => {
  it('opens from the more button and closes after an action', () => {
    const { element, destroy, save } = mount();
    const more = moreButton(element);

    expect(more.classList.contains('ax-toolbar-more')).toBe(true);
    expect(element.querySelector('.ax-toolbar-main')).not.toBeNull();
    expect(more.getAttribute('aria-expanded')).toBe('false');

    more.click();
    expect(element.classList.contains('is-open')).toBe(true);
    expect(more.getAttribute('aria-expanded')).toBe('true');

    element.querySelector<HTMLButtonElement>('[data-action="save"]')?.click();
    expect(save).toHaveBeenCalledTimes(1);
    expect(element.classList.contains('is-open')).toBe(false);

    destroy();
  });

  it('closes on Escape and on an outside pointer press', () => {
    const { element, destroy } = mount();
    const more = moreButton(element);

    more.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(element.classList.contains('is-open')).toBe(false);

    more.click();
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(element.classList.contains('is-open')).toBe(false);

    destroy();
  });

  it('closes after choosing a theme or toggling the view', () => {
    const { element, destroy, store, toggleView } = mount();
    const more = moreButton(element);

    more.click();
    element.querySelector<HTMLButtonElement>('[data-action="theme"]')?.click();
    element.querySelector<HTMLButtonElement>('[data-theme-choice="ink"]')?.click();
    expect(element.classList.contains('is-open')).toBe(false);
    expect(store.get().theme).toBe('ink');

    more.click();
    element.querySelector<HTMLButtonElement>('[data-action="view"]')?.click();
    expect(toggleView).toHaveBeenCalledTimes(1);
    expect(element.classList.contains('is-open')).toBe(false);

    destroy();
  });
});
