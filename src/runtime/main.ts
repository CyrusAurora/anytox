import { docToMarkdown } from '../export/markdown.js';
import { renderBody } from '../render/blocks.js';
import { renderChart } from '../render/chart.js';
import type { ChartBlock, Doc, TableBlock } from '../schema.js';
import { enterDeck, exitDeck, chartBox, deckChartHeight } from './deck.js';

export { chartBox, deckChartHeight };
import { mountEditor } from './editor.js';
import type { EditorController } from './editor.js';
import { getAt } from './pointer.js';
import { buildFile, download, fileNameFor, saveFile } from './save.js';
import type { SaveHandleRef } from './save.js';
import { createStore } from './state.js';
import type { Store } from './state.js';
import { mountToolbar } from './toolbar.js';
import type { ToolbarController } from './toolbar.js';
import { t } from './i18n.js';

type View = 'page' | 'deck';

interface InitialView {
  view: View;
  start?: number;
}

interface AnytoxWindow extends Window {
  anytox?: {
    getDoc: () => Doc;
    setDoc: (doc: Doc) => void;
  };
}

const CHART_MIN_HEIGHT = 220;
const CHART_MAX_HEIGHT = 380;
const CHART_RATIO = 0.56;
const RESIZE_DELAY = 150;
const TOAST_DELAY = 1800;
const UNDO_TOAST_DELAY = 5000;
const TOOLBAR_IDLE_DELAY = 1500;
const TOOLBAR_WAKE_Y = 80;
const EMBED_POST_DELAY = 150;
const DECK_PRINT_STYLE = '@page{size:1280px 720px;margin:0}';
const PAPER_SIZES: Record<string, string> = { a4: 'A4', letter: 'letter' };
const NAVIGATION_KEYS = new Set([
  'ArrowRight',
  'ArrowLeft',
  'ArrowUp',
  'ArrowDown',
  'PageDown',
  'PageUp',
  'Space',
  'Spacebar',
  'Enter',
  'Home',
  'End',
  'Backspace',
]);

let booted = false;
let store: Store<Doc> | null = null;
let root: HTMLElement | null = null;
let toolbar: ToolbarController | null = null;
let editor: EditorController | null = null;
let cssText = '';
let runtimeText = '';
let view: View = 'page';
let editing = false;
let deckIndex = 0;
let skipRender = false;
let resizeTimer: number | undefined;
let toastTimer: number | undefined;
let toastElement: HTMLElement | null = null;
let deckIdleTimer: number | undefined;
let embedTimer: number | undefined;
const handleRef: SaveHandleRef = { current: null };

function postDocToParent(doc: Doc): void {
  if (window.parent === window) {
    return;
  }
  window.clearTimeout(embedTimer);
  embedTimer = window.setTimeout(() => {
    window.parent.postMessage({ type: 'anytox:doc', doc }, '*');
  }, EMBED_POST_DELAY);
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  if (target.closest('input,textarea,select,[contenteditable="true"]') !== null) {
    return true;
  }
  const editable = target.closest('[contenteditable]');
  return editable !== null && editable.getAttribute('contenteditable') !== 'false';
}

function isChartBlock(value: unknown): value is ChartBlock {
  return typeof value === 'object' && value !== null && (value as { t?: unknown }).t === 'chart';
}

function findTable(doc: Doc, id: string): TableBlock | undefined {
  for (const section of doc.sections) {
    for (const block of section.blocks) {
      if (block.t === 'table' && block.id === id) {
        return block;
      }
    }
  }
  return undefined;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function withPath(html: string, path: string): string {
  const marker = '<figure class="ax-chart"';
  return html.startsWith(marker)
    ? `${marker} data-path="${escapeAttribute(path)}"${html.slice(marker.length)}`
    : html;
}

function cancelDeckIdle(): void {
  window.clearTimeout(deckIdleTimer);
  deckIdleTimer = undefined;
  toolbar?.element.classList.remove('is-deck-idle');
}

function scheduleDeckIdle(): void {
  if (view !== 'deck' || toolbar === null) {
    return;
  }
  cancelDeckIdle();
  toolbar.element.classList.remove('is-idle');
  deckIdleTimer = window.setTimeout(() => {
    if (view === 'deck') {
      toolbar?.element.classList.add('is-deck-idle');
    }
  }, TOOLBAR_IDLE_DELAY);
}

function wakeDeckToolbar(): void {
  if (view === 'deck') {
    scheduleDeckIdle();
  }
}

function onPointerMove(event: PointerEvent): void {
  if (view !== 'deck' || toolbar === null) {
    return;
  }
  if (event.clientY <= TOOLBAR_WAKE_Y) {
    wakeDeckToolbar();
    return;
  }
  if (!toolbar.element.classList.contains('is-deck-idle')) {
    scheduleDeckIdle();
  }
}

function cssPixels(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function deckSlideContentHeight(slide: HTMLElement): number {
  const style = window.getComputedStyle(slide);
  const height = slide.clientHeight > 0 ? slide.clientHeight : 720;
  return Math.max(0, height - cssPixels(style.paddingTop) - cssPixels(style.paddingBottom));
}

function outerHeight(element: HTMLElement): number {
  const style = window.getComputedStyle(element);
  return element.offsetHeight + cssPixels(style.marginTop) + cssPixels(style.marginBottom);
}

function deckGap(container: HTMLElement): number {
  const style = window.getComputedStyle(container);
  return cssPixels(style.rowGap) || cssPixels(style.gap);
}

function directChildOf(element: HTMLElement, container: HTMLElement): HTMLElement | null {
  let current: HTMLElement | null = element;
  while (current !== null && current.parentElement !== container) {
    current = current.parentElement;
  }
  return current;
}

function renderChartFigure(doc: Doc, figure: HTMLElement, width: number, height: number): void {
  const path = figure.dataset.path;
  if (path === undefined) {
    return;
  }
  const block = getAt(doc, path);
  if (!isChartBlock(block)) {
    return;
  }
  const table = findTable(doc, block.from);
  if (table === undefined) {
    return;
  }
  const html = renderChart(block, table, { lang: doc.lang, width, height });
  figure.outerHTML = withPath(html, path);
}

function withSlideLayout<T>(slide: HTMLElement, action: () => T): T {
  if (window.getComputedStyle(slide).display !== 'none') {
    return action();
  }
  const display = slide.style.display;
  const visibility = slide.style.visibility;
  slide.style.display = 'flex';
  slide.style.visibility = 'hidden';
  try {
    return action();
  } finally {
    slide.style.display = display;
    slide.style.visibility = visibility;
  }
}

function renderDeckCharts(doc: Doc, figures: HTMLElement[]): void {
  if (root === null) {
    return;
  }
  const docRoot = root;
  const bySlide = new Map<HTMLElement, HTMLElement[]>();
  for (const figure of figures) {
    const slide = figure.closest<HTMLElement>('.ax-slide');
    if (slide === null) {
      continue;
    }
    const group = bySlide.get(slide);
    if (group === undefined) {
      bySlide.set(slide, [figure]);
    } else {
      group.push(figure);
    }
  }

  for (const [slide, chartFigures] of bySlide) {
    withSlideLayout(slide, () => {
      const inner = slide.querySelector<HTMLElement>('.ax-slide-inner') ?? slide;
      const diagrams = Array.from(inner.querySelectorAll<HTMLElement>('.ax-diagram'));
      const visualRoots = new Set<HTMLElement>();
      for (const figure of chartFigures) {
        const child = directChildOf(figure, inner);
        if (child !== null) {
          visualRoots.add(child);
        }
      }
      for (const diagram of diagrams) {
        const child = directChildOf(diagram, inner);
        if (child !== null) {
          visualRoots.add(child);
        }
      }

      const saved = chartFigures.map((figure) => ({
        figure,
        height: figure.style.height,
        flex: figure.style.flex,
        minHeight: figure.style.minHeight,
      }));
      for (const entry of saved) {
        entry.figure.style.height = '0px';
        entry.figure.style.flex = 'none';
        entry.figure.style.minHeight = '0';
      }

      const otherHeights: number[] = [];
      for (const child of Array.from(inner.children)) {
        if (
          !(child instanceof HTMLElement) ||
          visualRoots.has(child) ||
          child.classList.contains('ax-notes') ||
          window.getComputedStyle(child).display === 'none'
        ) {
          continue;
        }
        otherHeights.push(outerHeight(child));
      }
      const height = deckChartHeight(
        deckSlideContentHeight(slide),
        otherHeights,
        deckGap(inner),
        chartFigures.length + diagrams.length,
      );

      for (const entry of saved) {
        entry.figure.style.height = entry.height;
        entry.figure.style.flex = entry.flex;
        entry.figure.style.minHeight = entry.minHeight;
      }

      for (const figure of chartFigures) {
        const width = Math.max(
          120,
          figure.clientWidth > 0 ? figure.clientWidth : docRoot.clientWidth || 640,
        );
        renderChartFigure(doc, figure, width, height);
      }
    });
  }
}

function renderCharts(): void {
  if (root === null || store === null) {
    return;
  }
  const doc = store.get();
  const figures = Array.from(root.querySelectorAll<HTMLElement>('.ax-chart[data-path]'));
  if (view === 'deck' && document.documentElement.dataset.axPhone !== 'true') {
    renderDeckCharts(doc, figures);
    return;
  }
  for (const figure of figures) {
    const width = Math.max(120, figure.clientWidth > 0 ? figure.clientWidth : root.clientWidth || 640);
    const height = Math.min(CHART_MAX_HEIGHT, Math.max(CHART_MIN_HEIGHT, width * CHART_RATIO));
    renderChartFigure(doc, figure, width, height);
  }
}

function openTablePaths(): Set<string> {
  const paths = new Set<string>();
  if (root === null) {
    return paths;
  }
  const wraps = root.querySelectorAll<HTMLElement>('.ax-table-wrap[data-table-path]');
  for (const wrap of Array.from(wraps)) {
    const path = wrap.dataset.tablePath;
    if (path !== undefined && path !== '' && wrap.querySelector('.ax-more[open]') !== null) {
      paths.add(path);
    }
  }
  return paths;
}

function restoreOpenTables(paths: Set<string>): void {
  if (root === null || paths.size === 0) {
    return;
  }
  const wraps = root.querySelectorAll<HTMLElement>('.ax-table-wrap[data-table-path]');
  for (const wrap of Array.from(wraps)) {
    const path = wrap.dataset.tablePath;
    if (path !== undefined && paths.has(path)) {
      const details = wrap.querySelector<HTMLDetailsElement>('.ax-more');
      if (details !== null) {
        details.open = true;
      }
    }
  }
}

function focusedPath(): string | undefined {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || root === null || !root.contains(active)) {
    return undefined;
  }
  return active.dataset.path;
}

function restoreFocusedPath(path: string | undefined): void {
  if (path === undefined || root === null) {
    return;
  }
  const fields = root.querySelectorAll<HTMLElement>('[data-path]');
  for (const field of Array.from(fields)) {
    if (field.dataset.path === path) {
      field.focus();
      return;
    }
  }
}

function render(): void {
  if (root === null || store === null) {
    return;
  }
  const doc = store.get();
  const openTables = openTablePaths();
  const focus = editing ? focusedPath() : undefined;
  root.innerHTML = renderBody(doc, { editable: editing });
  restoreOpenTables(openTables);
  renderCharts();
  editor?.decorate();
  restoreFocusedPath(focus);
}

function applyDocument(doc: Doc): void {
  document.documentElement.dataset.theme = doc.theme ?? 'paper';
  document.documentElement.lang = doc.lang ?? 'en';
  document.title = doc.title;
}

function restartDeck(): void {
  if (root === null || store === null) {
    return;
  }
  exitDeck();
  render();
  enterDeck(root, {
    lang: store.get().lang,
    start: deckIndex,
    onIndexChange: (index) => {
      deckIndex = index;
      renderCharts();
    },
  });
  scheduleDeckIdle();
}

function renderCurrent(): void {
  if (view === 'deck') {
    restartDeck();
  } else {
    render();
  }
}

function markReady(): void {
  document.documentElement.dataset.anytoxReady = '1';
}

function setView(next: View, start?: number): void {
  if (store === null || root === null) {
    return;
  }
  const doc = store.get();
  view = next;
  document.documentElement.dataset.view = next;

  if (next === 'deck') {
    enterDeck(root, {
      lang: doc.lang,
      start: start ?? deckIndex,
      onIndexChange: (index) => {
        deckIndex = index;
        renderCharts();
      },
    });
    scheduleDeckIdle();
  } else {
    cancelDeckIdle();
    exitDeck();
    render();
  }

  if (doc.view !== next) {
    skipRender = true;
    store.set({ ...doc, view: next });
    skipRender = false;
  }
  toolbar?.refresh();
  markReady();
}

function toggleView(): void {
  setView(view === 'page' ? 'deck' : 'page');
}

function applyEditing(next: boolean): void {
  if (editing === next) {
    return;
  }
  editing = next;
  document.documentElement.classList.toggle('ax-editing', editing);
  editor?.setActive(editing);
  renderCurrent();
  toolbar?.refresh();
}

function onEditEvent(event: Event): void {
  const detail = (event as CustomEvent<{ editing?: unknown }>).detail;
  const next = typeof detail?.editing === 'boolean' ? detail.editing : !editing;
  applyEditing(next);
}

function requestEditing(next: boolean): void {
  if (editing === next) {
    return;
  }
  document.dispatchEvent(new CustomEvent('anytox:edit', { detail: { editing: next } }));
}

function toggleEdit(): void {
  requestEditing(!editing);
}

function undo(): void {
  store?.undo();
}

function redo(): void {
  store?.redo();
}

interface ToastAction {
  label: string;
  onClick: () => void;
}

function toast(message: string, action?: ToastAction, delay = TOAST_DELAY): void {
  if (toastElement === null) {
    toastElement = document.createElement('div');
    toastElement.className = 'ax-toast';
    toastElement.setAttribute('role', 'status');
    document.body.appendChild(toastElement);
  }
  toastElement.textContent = message;
  if (action !== undefined) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ax-toast-action';
    button.textContent = action.label;
    button.setAttribute('aria-label', action.label);
    button.addEventListener('click', () => {
      window.clearTimeout(toastTimer);
      if (toastElement !== null) {
        toastElement.hidden = true;
      }
      action.onClick();
    });
    toastElement.appendChild(button);
  }
  toastElement.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (toastElement !== null) {
      toastElement.hidden = true;
    }
  }, delay);
}

async function save(): Promise<void> {
  if (store === null) {
    return;
  }
  const doc = store.get();
  const mode = document.documentElement.dataset.mode;
  const content = buildFile({
    css: cssText,
    runtime: runtimeText,
    doc,
    mode: mode === 'light' || mode === 'dark' ? mode : undefined,
  });
  await saveFile(content, fileNameFor(doc), handleRef);
  store.markSaved();
  toolbar?.refresh();
  toast(t('saved', doc.lang));
}

function exportMarkdown(): void {
  if (store === null) {
    return;
  }
  const doc = store.get();
  download(docToMarkdown(doc), fileNameFor(doc).replace(/\.html$/, '.md'), 'text/markdown');
}

function exportJson(): void {
  if (store === null) {
    return;
  }
  const doc = store.get();
  download(JSON.stringify(doc, null, 2), fileNameFor(doc).replace(/\.html$/, '.json'), 'application/json');
}

function printDocument(): void {
  const previous = view;
  if (previous === 'deck') {
    setView('page');
  }
  const restore = (): void => {
    window.removeEventListener('afterprint', restore);
    if (previous === 'deck') {
      setView('deck');
    }
  };
  window.addEventListener('afterprint', restore, { once: true });
  if (typeof window.print === 'function') {
    window.print();
  } else {
    restore();
  }
}

function isDeckPrint(): boolean {
  return new URLSearchParams(window.location.search).get('print') === 'deck';
}

function enableDeckPrint(): void {
  document.documentElement.dataset.print = 'deck';
  if (document.querySelector('style[data-anytox-print]') !== null) {
    return;
  }
  const style = document.createElement('style');
  style.dataset.anytoxPrint = 'deck';
  style.textContent = DECK_PRINT_STYLE;
  document.head.appendChild(style);
}

function applyUrlFlags(): void {
  const params = new URLSearchParams(window.location.search);
  if (params.get('export') === '1') {
    document.documentElement.dataset.export = '1';
  }

  if (isDeckPrint()) {
    return;
  }
  const paper = params.get('paper');
  if (paper === null || !(paper in PAPER_SIZES)) {
    return;
  }
  if (document.querySelector('style[data-anytox-paper]') !== null) {
    return;
  }
  const style = document.createElement('style');
  style.dataset.anytoxPaper = paper;
  style.textContent = `@page{size:${PAPER_SIZES[paper]};margin:0}`;
  document.head.appendChild(style);
}

function resolveInitialView(doc: Doc): InitialView {
  const params = new URLSearchParams(window.location.search);
  if (params.get('print') === 'deck') {
    return { view: 'deck' };
  }
  const param = params.get('view');
  if (param === 'deck' || param === 'page') {
    return { view: param };
  }
  const match = /^(?:slide-)?(\d+)$/.exec(window.location.hash.replace(/^#/, ''));
  if (match !== null) {
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > 0) {
      return { view: 'deck', start: value - 1 };
    }
  }
  return { view: doc.view ?? 'page' };
}

function onKeyDown(event: KeyboardEvent): void {
  if (view === 'deck' && !NAVIGATION_KEYS.has(event.key)) {
    wakeDeckToolbar();
  }

  if (event.defaultPrevented) {
    return;
  }

  if (event.ctrlKey || event.metaKey) {
    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      void save();
      return;
    }
    if (key === 'z') {
      event.preventDefault();
      editor?.commitFocused(false);
      if (event.shiftKey) {
        redo();
      } else {
        undo();
      }
      return;
    }
    if (key === 'y') {
      event.preventDefault();
      editor?.commitFocused(false);
      redo();
      return;
    }
    return;
  }

  if (event.altKey || isEditable(event.target)) {
    return;
  }

  if (event.key === 'p' || event.key === 'P') {
    event.preventDefault();
    toggleView();
  } else if (event.key === 'e' || event.key === 'E') {
    event.preventDefault();
    toggleEdit();
  } else if (event.key === '?') {
    event.preventDefault();
    toolbar?.show();
  }
}

function onResize(): void {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    renderCharts();
  }, RESIZE_DELAY);
}

function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (store?.dirty === true) {
    event.preventDefault();
    event.returnValue = '';
  }
}

function onRootClickCapture(event: MouseEvent): void {
  if (!editing || view !== 'deck') {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  if (target.closest('a,button,input,select,textarea,[contenteditable],.ax-section-tools') !== null) {
    return;
  }
  event.stopPropagation();
}

export function boot(): void {
  if (booted) {
    return;
  }
  const docScript = document.getElementById('anytox-doc');
  const rootElement = document.getElementById('anytox-root');
  if (docScript === null || rootElement === null) {
    return;
  }

  let parsed: Doc;
  try {
    parsed = JSON.parse(docScript.textContent ?? '') as Doc;
  } catch {
    return;
  }

  booted = true;
  store = createStore(parsed);
  root = rootElement;
  cssText = document.getElementById('anytox-css')?.textContent ?? '';
  runtimeText = document.getElementById('anytox-runtime')?.textContent ?? '';

  store.subscribe((next) => {
    postDocToParent(next);
    applyDocument(next);
    if (!skipRender) {
      renderCurrent();
    }
    toolbar?.refresh();
  });

  if (isDeckPrint()) {
    enableDeckPrint();
  }
  applyUrlFlags();
  applyDocument(parsed);
  const initial = resolveInitialView(parsed);
  view = initial.view;
  document.documentElement.dataset.view = view;
  render();

  toolbar = mountToolbar({
    store,
    getView: () => view,
    toggleView,
    toggleEdit,
    isEditing: () => editing,
    save,
    exportMarkdown,
    exportJson,
    print: printDocument,
  });

  editor = mountEditor({
    root: rootElement,
    store,
    notify: (message, undo) => {
      toast(
        message,
        undo === undefined ? undefined : { label: t('undo', parsed.lang), onClick: undo },
        undo === undefined ? TOAST_DELAY : UNDO_TOAST_DELAY,
      );
    },
    exit: () => applyEditing(false),
  });

  rootElement.addEventListener('click', onRootClickCapture, true);
  document.addEventListener('anytox:edit', onEditEvent);

  if (view === 'deck') {
    enterDeck(root, {
      lang: parsed.lang,
      start: initial.start,
      onIndexChange: (index) => {
        deckIndex = index;
        renderCharts();
      },
    });
    scheduleDeckIdle();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('beforeunload', onBeforeUnload);

  (window as AnytoxWindow).anytox = {
    getDoc: () => store?.get() ?? parsed,
    setDoc: (doc: Doc) => {
      store?.set(doc);
    },
  };

  markReady();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
