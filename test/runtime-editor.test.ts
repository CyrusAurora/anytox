// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderBody } from '../src/render/blocks.js';
import { mountEditor } from '../src/runtime/editor.js';
import type { EditorController } from '../src/runtime/editor.js';
import { createStore } from '../src/runtime/state.js';
import type { Store } from '../src/runtime/state.js';
import type { Doc } from '../src/schema.js';

interface Notification {
  message: string;
  undo?: () => void;
}

interface Harness {
  root: HTMLElement;
  store: Store<Doc>;
  editor: EditorController;
  notifications: Notification[];
}

function sampleDoc(): Doc {
  return {
    v: 1,
    title: 'Editor Doc',
    lang: 'en',
    theme: 'paper',
    sections: [
      {
        id: 's1',
        heading: 'Numbers',
        layout: 'stack',
        blocks: [
          { t: 'p', text: 'Original' },
          {
            t: 'table',
            id: 't1',
            cols: ['name', 'value'],
            rows: [
              ['A', 1],
              ['B', 2],
            ],
          },
          { t: 'stat', label: 'Total', from: 't1', col: 'value', calc: 'sum' },
        ],
      },
      { id: 's2', heading: 'Second', blocks: [{ t: 'p', text: 'Two' }] },
    ],
  };
}

let harness: Harness | null = null;

function setup(doc: Doc = sampleDoc()): Harness {
  document.documentElement.className = '';
  document.documentElement.dataset.view = 'page';
  document.body.innerHTML = '<main id="anytox-root"></main>';
  const root = document.getElementById('anytox-root') as HTMLElement;
  const store = createStore(doc);
  const notifications: Notification[] = [];
  const editing = { value: false };

  const editor = mountEditor({
    root,
    store,
    notify: (message, undo) => {
      notifications.push(undo === undefined ? { message } : { message, undo });
    },
    exit: () => {
      editing.value = false;
      document.documentElement.classList.remove('ax-editing');
      editor.setActive(false);
      render();
    },
  });

  function render(): void {
    root.innerHTML = renderBody(store.get(), { editable: editing.value });
    editor.decorate();
  }

  store.subscribe(render);
  editing.value = true;
  document.documentElement.classList.add('ax-editing');
  editor.setActive(true);
  render();

  harness = { root, store, editor, notifications };
  return harness;
}

function field(path: string): HTMLElement {
  const root = harness?.root;
  expect(root).toBeDefined();
  const element = Array.from(root?.querySelectorAll<HTMLElement>('[data-path]') ?? []).find(
    (candidate) => candidate.dataset.path === path,
  );
  expect(element, `missing ${path}`).toBeDefined();
  return element as HTMLElement;
}

function press(element: HTMLElement, key: string): void {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

afterEach(() => {
  harness?.editor.destroy();
  harness = null;
  document.body.innerHTML = '';
});

describe('editor text fields', () => {
  it('writes a paragraph on blur and restores it with undo', () => {
    const { store } = setup();
    const paragraph = field('/sections/0/blocks/0/text');
    paragraph.focus();
    paragraph.textContent = 'Changed';
    paragraph.blur();

    expect(store.get().sections[0].blocks[0]).toEqual({ t: 'p', text: 'Changed' });

    store.undo();
    expect(store.get().sections[0].blocks[0]).toEqual({ t: 'p', text: 'Original' });
  });

  it('commits a heading on Enter without inserting a newline', () => {
    const { store } = setup();
    const heading = field('/sections/0/heading');
    heading.focus();
    heading.textContent = 'New Heading';
    press(heading, 'Enter');

    expect(store.get().sections[0].heading).toBe('New Heading');
    expect(store.get().sections[0].heading).not.toContain('\n');
  });

  it('keeps focus on the field that receives it after a commit re-render', async () => {
    const { store } = setup();
    const first = field('/sections/0/blocks/0/text');
    const second = field('/sections/1/blocks/0/text');
    first.focus();
    first.textContent = 'First';
    second.focus();

    expect(store.get().sections[0].blocks[0]).toEqual({ t: 'p', text: 'First' });
    await Promise.resolve();
    expect(document.activeElement?.getAttribute('data-path')).toBe('/sections/1/blocks/0/text');
  });

  it('inserts only plain text on paste', () => {
    const { store } = setup();
    const paragraph = field('/sections/0/blocks/0/text');
    paragraph.focus();
    paragraph.textContent = '';
    const clipboard = {
      getData: (type: string): string => (type === 'text/plain' ? 'Pasted' : '<b>rich</b>'),
    };
    const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', { value: clipboard });
    paragraph.dispatchEvent(event);
    paragraph.blur();

    expect(store.get().sections[0].blocks[0]).toEqual({ t: 'p', text: 'Pasted' });
  });

  it('reverts a field and leaves edit mode on Escape', () => {
    const { store, root } = setup();
    const paragraph = field('/sections/0/blocks/0/text');
    paragraph.focus();
    paragraph.textContent = 'Changed';
    press(paragraph, 'Escape');

    expect(store.get().sections[0].blocks[0]).toEqual({ t: 'p', text: 'Original' });
    expect(document.documentElement.classList.contains('ax-editing')).toBe(false);
    const rendered = root.querySelector<HTMLElement>('[data-path="/sections/0/blocks/0/text"]');
    expect(rendered?.getAttribute('contenteditable')).toBeNull();
  });
});

describe('editor tables and sections', () => {
  it('recomputes a stat after a table cell edit', () => {
    const { store } = setup();
    const cell = field('/sections/0/blocks/1/rows/0/1');
    cell.focus();
    cell.textContent = '10';
    cell.blur();

    expect(store.get().sections[0].blocks[1]).toMatchObject({ t: 'table' });
    const table = store.get().sections[0].blocks[1];
    expect(table.t === 'table' ? table.rows[0][1] : undefined).toBe(10);
    expect(document.querySelector('.ax-stat-value')?.textContent).toBe('12');

    store.undo();
    expect(document.querySelector('.ax-stat-value')?.textContent).toBe('3');
  });

  it('moves a section down from its tool row', () => {
    const { root, store } = setup();
    const button = root.querySelector<HTMLButtonElement>(
      '.ax-section [data-action="move-down"]',
    );
    expect(button).not.toBeNull();
    button?.click();

    expect(store.get().sections.map((section) => section.id)).toEqual(['s2', 's1']);
  });

  it('deletes a section and restores it from the toast undo action', () => {
    const { root, store, notifications } = setup();
    const button = root.querySelector<HTMLButtonElement>(
      '.ax-section [data-action="delete"]',
    );
    expect(button).not.toBeNull();
    button?.click();

    expect(store.get().sections.map((section) => section.id)).toEqual(['s2']);
    expect(notifications).toHaveLength(1);
    expect(notifications[0].undo).toBeDefined();

    notifications[0].undo?.();
    expect(store.get().sections.map((section) => section.id)).toEqual(['s1', 's2']);
  });
});

describe('runtime editor wiring', () => {
  it('enters edit mode from the anytox:edit event and commits through the document', async () => {
    vi.resetModules();
    const { renderHtml } = await import('../src/render/index.js');
    const doc = sampleDoc();
    window.history.replaceState(null, '', '/');
    const parsed = new DOMParser().parseFromString(
      renderHtml(doc, { runtime: '/*runtime*/', generator: 'Test' }),
      'text/html',
    );
    document.head.innerHTML = parsed.head.innerHTML;
    document.body.innerHTML = parsed.body.innerHTML;
    document.documentElement.removeAttribute('data-mode');
    document.documentElement.dataset.view = 'page';

    await import('../src/runtime/main.js');
    document.dispatchEvent(new CustomEvent('anytox:edit', { detail: { editing: true } }));

    expect(document.documentElement.classList.contains('ax-editing')).toBe(true);
    const target = document.querySelector<HTMLElement>('[data-path="/sections/0/blocks/0/text"]');
    expect(target?.getAttribute('contenteditable')).toBe('plaintext-only');

    target?.focus();
    if (target !== null) {
      target.textContent = 'Wired';
      target.blur();
    }

    const api = (window as Window & { anytox?: { getDoc: () => Doc } }).anytox;
    expect(api?.getDoc().sections[0].blocks[0]).toEqual({ t: 'p', text: 'Wired' });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
    expect(document.documentElement.classList.contains('ax-editing')).toBe(false);
  });
});
