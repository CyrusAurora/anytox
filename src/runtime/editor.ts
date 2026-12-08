import type { Doc, Section } from '../schema.js';
import { t } from './i18n.js';
import { icons } from './icons.js';
import type { IconName } from './icons.js';
import { getAt, moveItem, removeAt, setAt } from './pointer.js';
import type { Store } from './state.js';

export interface EditorContext {
  root: HTMLElement;
  store: Store<Doc>;
  notify: (message: string, undo?: () => void) => void;
  exit: () => void;
}

export interface EditorController {
  setActive: (active: boolean) => void;
  decorate: () => void;
  commitFocused: (restore?: boolean) => boolean;
  destroy: () => void;
}

interface FocusedField {
  element: HTMLElement;
  path: string;
  original: string;
}

const LAYOUTS: NonNullable<Section['layout']>[] = ['auto', 'stack', 'split', 'grid', 'hero'];
const TABLE_CELL = /^\/sections\/(?:0|[1-9]\d*)\/blocks\/(?:0|[1-9]\d*)\/rows\/(?:0|[1-9]\d*)\/(?:0|[1-9]\d*)$/;
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

let plaintextSupport: boolean | undefined;

function supportsPlaintext(): boolean {
  if (plaintextSupport !== undefined) {
    return plaintextSupport;
  }
  const probe = document.createElement('div');
  try {
    probe.contentEditable = 'plaintext-only';
  } catch {
    plaintextSupport = false;
    return plaintextSupport;
  }
  plaintextSupport = probe.contentEditable === 'plaintext-only';
  return plaintextSupport;
}

function isTextField(element: Element): element is HTMLElement {
  return element instanceof HTMLElement && element.hasAttribute('data-path') && element.tagName !== 'FIGURE';
}

function isSingleLine(element: HTMLElement): boolean {
  if (element.classList.contains('ax-subtitle')) {
    return true;
  }
  switch (element.tagName) {
    case 'H1':
    case 'H2':
    case 'H3':
    case 'H4':
    case 'H5':
    case 'H6':
    case 'TD':
    case 'TH':
    case 'LI':
    case 'SPAN':
    case 'CAPTION':
    case 'FIGCAPTION':
      return true;
    default:
      return false;
  }
}

function tableCellValue(path: string, text: string): unknown {
  if (!TABLE_CELL.test(path)) {
    return text;
  }
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }
  const compact = trimmed.replace(/[,\s\u00a0\u202f]/g, '').replace(/\u2212/g, '-');
  if (NUMBER.test(compact)) {
    const value = Number(compact);
    if (Number.isFinite(value)) {
      return value;
    }
  }
  return text;
}

function layoutLabel(layout: Section['layout']): string {
  const value = layout ?? 'auto';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function insertPlainText(text: string, field: HTMLElement): void {
  if (typeof document.execCommand === 'function') {
    try {
      if (document.execCommand('insertText', false, text)) {
        return;
      }
    } catch {
      // Fall through to Range insertion.
    }
  }

  const selection = window.getSelection();
  if (selection === null) {
    field.appendChild(document.createTextNode(text));
    return;
  }
  if (selection.rangeCount === 0) {
    const anchor = document.createRange();
    anchor.selectNodeContents(field);
    anchor.collapse(false);
    selection.addRange(anchor);
  }
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  const after = document.createRange();
  after.setStartAfter(node);
  after.collapse(true);
  selection.removeAllRanges();
  selection.addRange(after);
}

export function mountEditor(ctx: EditorContext): EditorController {
  const { root, store } = ctx;
  let active = false;
  let focused: FocusedField | null = null;
  let committing = false;

  function fieldOf(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) {
      return null;
    }
    const element = target.closest<HTMLElement>('[data-path]');
    if (element === null || !root.contains(element) || !isTextField(element)) {
      return null;
    }
    return element.dataset.path === undefined ? null : element;
  }

  function storedText(path: string): string {
    const value = getAt(store.get(), path);
    return value === null || value === undefined ? '' : String(value);
  }

  function focusPath(path: string): void {
    const fields = root.querySelectorAll<HTMLElement>('[data-path]');
    for (const field of Array.from(fields)) {
      if (field.dataset.path === path && isTextField(field)) {
        field.focus();
        return;
      }
    }
  }

  function restoreFocus(path: string): void {
    focusPath(path);
    queueMicrotask(() => {
      if (!active) {
        return;
      }
      if (!root.contains(document.activeElement)) {
        focusPath(path);
      }
    });
  }

  function commitField(state: FocusedField, related: EventTarget | null, restore: boolean): boolean {
    const text = (state.element.textContent ?? '').replace(/(?:\r?\n)+$/, '');
    if (text === state.original) {
      return false;
    }

    const value = tableCellValue(state.path, text);
    const nextPath = fieldOf(related)?.dataset.path;
    const keepFocus = restore && (related === null ? document.hasFocus() : root.contains(related as Node));

    committing = true;
    try {
      store.set(setAt(store.get(), state.path, value), { label: 'edit-text' });
    } finally {
      committing = false;
    }

    if (keepFocus) {
      restoreFocus(nextPath ?? state.path);
    }
    return true;
  }

  function commitFocused(restore = true): boolean {
    const state = focused;
    if (state === null) {
      return false;
    }
    focused = null;
    return commitField(state, null, restore);
  }

  function revertField(field: HTMLElement): void {
    if (focused !== null && focused.element === field) {
      field.textContent = focused.original;
      focused = null;
      return;
    }
    const path = field.dataset.path;
    if (path !== undefined) {
      field.textContent = storedText(path);
    }
  }

  function onFocusIn(event: FocusEvent): void {
    if (!active) {
      return;
    }
    const field = fieldOf(event.target);
    if (field === null || field.dataset.path === undefined) {
      return;
    }
    focused = { element: field, path: field.dataset.path, original: field.textContent ?? '' };
  }

  function onFocusOut(event: FocusEvent): void {
    if (!active || committing) {
      return;
    }
    const field = fieldOf(event.target);
    if (field === null) {
      return;
    }
    const path = field.dataset.path ?? '';
    const state =
      focused !== null && focused.element === field
        ? focused
        : { element: field, path, original: storedText(path) };
    focused = null;
    commitField(state, event.relatedTarget, true);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!active) {
      return;
    }
    const field = fieldOf(event.target);
    if (field === null) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      revertField(field);
      ctx.exit();
      return;
    }
    if (event.key === 'Enter') {
      if (event.shiftKey && !isSingleLine(field)) {
        return;
      }
      event.preventDefault();
      field.blur();
    }
  }

  function onPaste(event: ClipboardEvent): void {
    if (!active) {
      return;
    }
    const field = fieldOf(event.target);
    if (field === null) {
      return;
    }
    const text = event.clipboardData?.getData('text/plain');
    if (text === undefined) {
      return;
    }
    event.preventDefault();
    insertPlainText(text, field);
  }

  function makeTool(action: string, icon: IconName, label: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = action;
    button.title = label;
    button.setAttribute('aria-label', label);
    const span = document.createElement('span');
    span.className = 'ax-icon';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = icons[icon];
    button.appendChild(span);
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    return button;
  }

  function moveSection(index: number, delta: number): void {
    const doc = store.get();
    const target = index + delta;
    if (target < 0 || target >= doc.sections.length) {
      return;
    }
    store.set(moveItem(doc, '/sections', index, target), { label: 'move-section' });
  }

  function cycleLayout(index: number): void {
    const doc = store.get();
    const section = doc.sections[index];
    if (section === undefined) {
      return;
    }
    const current = section.layout ?? 'auto';
    const position = LAYOUTS.indexOf(current);
    const next = LAYOUTS[(position + 1) % LAYOUTS.length];
    store.set(setAt(doc, `/sections/${index}/layout`, next), { label: 'section-layout' });
  }

  function deleteSection(index: number): void {
    const doc = store.get();
    const section = doc.sections[index];
    if (section === undefined) {
      return;
    }
    store.set(removeAt(doc, `/sections/${index}`), { label: 'delete-section' });
    ctx.notify(t('deleted', doc.lang), () => {
      store.undo();
    });
  }

  function decorateSection(section: HTMLElement, index: number, total: number, lang?: string): void {
    for (const child of Array.from(section.children)) {
      if (child.classList.contains('ax-section-tools')) {
        child.remove();
      }
    }

    const data = store.get().sections[index];
    const tools = document.createElement('div');
    tools.className = 'ax-section-tools';
    tools.setAttribute('role', 'toolbar');
    tools.setAttribute('aria-label', t('layout', lang));

    const up = makeTool('move-up', 'arrow-up', t('moveUp', lang));
    up.disabled = index === 0;
    up.addEventListener('click', () => {
      commitFocused(false);
      moveSection(index, -1);
    });

    const down = makeTool('move-down', 'arrow-down', t('moveDown', lang));
    down.disabled = index >= total - 1;
    down.addEventListener('click', () => {
      commitFocused(false);
      moveSection(index, 1);
    });

    const layoutTitle = `${t('layout', lang)}: ${layoutLabel(data?.layout)}`;
    const layout = makeTool('layout', 'layout', layoutTitle);
    layout.addEventListener('click', () => {
      commitFocused(false);
      cycleLayout(index);
    });

    const remove = makeTool('delete', 'trash', t('delete', lang));
    remove.addEventListener('click', () => {
      commitFocused(false);
      deleteSection(index);
    });

    tools.append(up, down, layout, remove);
    section.insertBefore(tools, section.firstChild);
  }

  function decorate(): void {
    if (!active) {
      return;
    }
    const plaintext = supportsPlaintext();
    const fields = root.querySelectorAll<HTMLElement>('[data-path]');
    for (const field of Array.from(fields)) {
      if (!isTextField(field)) {
        continue;
      }
      field.setAttribute('contenteditable', plaintext ? 'plaintext-only' : 'true');
      field.setAttribute('spellcheck', 'true');
      field.setAttribute('tabindex', '0');
    }

    const lang = store.get().lang;
    const sections = Array.from(root.querySelectorAll<HTMLElement>('.ax-section'));
    sections.forEach((section, index) => {
      decorateSection(section, index, sections.length, lang);
    });
  }

  function setActive(next: boolean): void {
    if (active === next) {
      if (next) {
        decorate();
      }
      return;
    }
    if (!next) {
      active = false;
      commitFocused(false);
      return;
    }
    active = true;
    decorate();
  }

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (!active || event.key !== 'Escape') {
      return;
    }
    if (fieldOf(event.target) !== null) {
      return;
    }
    event.preventDefault();
    ctx.exit();
  }

  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('blur', onFocusOut, true);
  root.addEventListener('focusout', onFocusOut);
  root.addEventListener('keydown', onKeyDown);
  root.addEventListener('paste', onPaste);
  document.addEventListener('keydown', onDocumentKeyDown);

  return {
    setActive,
    decorate,
    commitFocused,
    destroy(): void {
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('blur', onFocusOut, true);
      root.removeEventListener('focusout', onFocusOut);
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('paste', onPaste);
      document.removeEventListener('keydown', onDocumentKeyDown);
    },
  };
}
