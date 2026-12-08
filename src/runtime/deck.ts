export interface DeckOptions {
  lang?: string;
  start?: number;
  onIndexChange?: (index: number, total: number) => void;
}

const STAGE_WIDTH = 1280;
const STAGE_HEIGHT = 720;
const PADDING = 64;
const AVAILABLE = STAGE_HEIGHT - PADDING * 2;
const MIN_FIT = 0.75;
const STAGE_RATIO = STAGE_WIDTH / STAGE_HEIGHT;
const CHART_MIN_WIDTH = 120;
const CHART_MIN_HEIGHT = 200;
const CHART_MAX_HEIGHT = 520;
const CHART_FALLBACK_WIDTH = 640;
const CHART_RATIO = 0.56;
const PHONE_QUERY = '(max-width: 699px) and (orientation: portrait)';

export interface ChartBox {
  width: number;
  height: number;
}

export function chartBox(figureWidth: number, availableHeight: number): ChartBox {
  const width =
    Number.isFinite(figureWidth) && figureWidth > 0
      ? Math.max(CHART_MIN_WIDTH, Math.round(figureWidth))
      : CHART_FALLBACK_WIDTH;
  const measured =
    Number.isFinite(availableHeight) && availableHeight > 0 ? availableHeight : width * CHART_RATIO;
  return { width, height: Math.max(CHART_MIN_HEIGHT, Math.round(measured)) };
}

export function deckChartHeight(
  slideContentHeight: number,
  otherHeights: number[],
  gap: number,
  chartCount: number,
): number {
  const count = Number.isFinite(chartCount) ? Math.max(1, Math.floor(chartCount)) : 1;
  const safeGap = Number.isFinite(gap) ? Math.max(0, gap) : 0;
  const content = Number.isFinite(slideContentHeight) ? Math.max(0, slideContentHeight) : 0;
  const otherTotal = otherHeights.reduce(
    (sum, height) => sum + (Number.isFinite(height) ? Math.max(0, height) : 0),
    0,
  );
  const gapTotal = safeGap * Math.max(0, otherHeights.length + count - 1);
  const available = (content - otherTotal - gapTotal) / count;
  return Math.round(Math.min(CHART_MAX_HEIGHT, Math.max(CHART_MIN_HEIGHT, available)));
}

export function planSlides(blockHeights: number[], available: number, minScale: number): number[][] {
  if (blockHeights.length === 0) {
    return [];
  }
  const scale = minScale > 0 && Number.isFinite(minScale) ? minScale : 1;
  const capacity = Math.max(0, available) / scale;
  const pages: number[][] = [];
  let current: number[] = [];
  let used = 0;

  blockHeights.forEach((height, index) => {
    const safe = Number.isFinite(height) ? Math.max(0, height) : 0;
    if (current.length > 0 && used + safe > capacity) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(index);
    used += safe;
  });

  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

export interface PlanBlock {
  height: number;
  flexible: boolean;
}

export function planSection(blocks: PlanBlock[], available: number, minScale: number): number[][] {
  return planSlides(
    blocks.map((block) => (block.flexible ? CHART_MIN_HEIGHT : block.height)),
    available,
    minScale,
  );
}

let activeRoot: HTMLElement | null = null;
let slides: HTMLElement[] = [];
let index = 0;
let lang = 'en';
let onIndexChange: DeckOptions['onIndexChange'];
let counter: HTMLElement | null = null;
let notesPanel: HTMLElement | null = null;
let notesVisible = false;
let fadeTimer: number | undefined;
let resizeTimer: number | undefined;
let swipe: { x: number; y: number } | null = null;
let listeners: Array<() => void> = [];

function clampIndex(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(Math.max(0, Math.trunc(value)), Math.max(0, slides.length - 1));
}

function isChinese(): boolean {
  return lang.toLowerCase().startsWith('zh');
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  if (target.closest('input,textarea,select,[contenteditable="true"]') !== null) {
    return true;
  }
  const editable = target.closest('[contenteditable]');
  return editable !== null && editable.getAttribute('contenteditable') !== 'false';
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('a,button,input,select,textarea,[contenteditable]') !== null;
}

function innerOf(slide: HTMLElement): HTMLElement | null {
  for (const child of Array.from(slide.children)) {
    if (child instanceof HTMLElement && child.classList.contains('ax-slide-inner')) {
      return child;
    }
  }
  return null;
}

function ensureInner(slide: HTMLElement): HTMLElement {
  const existing = innerOf(slide);
  if (existing !== null) {
    return existing;
  }
  const inner = document.createElement('div');
  inner.className = 'ax-slide-inner';
  while (slide.firstChild !== null) {
    inner.appendChild(slide.firstChild);
  }
  slide.appendChild(inner);
  return inner;
}

function unwrap(slide: HTMLElement): void {
  const inner = innerOf(slide);
  if (inner === null) {
    return;
  }
  while (inner.firstChild !== null) {
    slide.insertBefore(inner.firstChild, inner);
  }
  inner.remove();
}

function px(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function measure(slide: HTMLElement): number {
  const inner = ensureInner(slide);
  const display = slide.style.display;
  const visibility = slide.style.visibility;
  const fit = inner.style.getPropertyValue('--ax-fit');
  slide.style.display = 'flex';
  slide.style.visibility = 'hidden';
  inner.style.removeProperty('--ax-fit');

  let height = 0;
  for (const child of Array.from(inner.children)) {
    if (!(child instanceof HTMLElement) || child.classList.contains('ax-notes')) {
      continue;
    }
    const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(child) : null;
    if (style?.display === 'none') {
      continue;
    }
    const own = child.offsetHeight || child.getBoundingClientRect().height;
    height += px(style?.marginTop) + own + px(style?.marginBottom);
  }

  if (fit !== '') {
    inner.style.setProperty('--ax-fit', fit);
  }
  slide.style.display = display;
  slide.style.visibility = visibility;
  return height;
}

const FLEXIBLE_SELECTOR = '.ax-chart, .ax-diagram';

interface PinnedStyle {
  element: HTMLElement;
  height: string;
  maxHeight: string;
  flex: string;
  minHeight: string;
}

function pinFlexibleMinimum(slide: HTMLElement): () => void {
  const elements = Array.from(slide.querySelectorAll<HTMLElement>(FLEXIBLE_SELECTOR));
  const saved: PinnedStyle[] = elements.map((element) => ({
    element,
    height: element.style.height,
    maxHeight: element.style.maxHeight,
    flex: element.style.flex,
    minHeight: element.style.minHeight,
  }));

  for (const entry of saved) {
    entry.element.style.height = `${CHART_MIN_HEIGHT}px`;
    entry.element.style.maxHeight = 'none';
    entry.element.style.flex = 'none';
    entry.element.style.minHeight = '0';
  }

  return () => {
    for (const entry of saved) {
      entry.element.style.height = entry.height;
      entry.element.style.maxHeight = entry.maxHeight;
      entry.element.style.flex = entry.flex;
      entry.element.style.minHeight = entry.minHeight;
    }
  };
}

function measureWithFlexibleMinimum(slide: HTMLElement): number {
  const restore = pinFlexibleMinimum(slide);
  try {
    return measure(slide);
  } finally {
    restore();
  }
}

function containsFlexible(node: HTMLElement): boolean {
  return node.matches(FLEXIBLE_SELECTOR) || node.querySelector(FLEXIBLE_SELECTOR) !== null;
}

function contentNodes(slide: HTMLElement): HTMLElement[] {
  const inner = ensureInner(slide);
  return Array.from(inner.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement &&
      child.tagName !== 'H2' &&
      !child.classList.contains('ax-notes') &&
      !child.hasAttribute('data-cont-heading'),
  );
}

function headingOf(slide: HTMLElement): HTMLElement | undefined {
  const inner = ensureInner(slide);
  return Array.from(inner.children).find(
    (child): child is HTMLElement => child instanceof HTMLElement && child.tagName === 'H2',
  );
}

function restoreContinuations(root: HTMLElement): void {
  const all = Array.from(root.querySelectorAll<HTMLElement>('.ax-slide'));
  for (const clone of all) {
    if (!clone.hasAttribute('data-cont')) {
      continue;
    }
    let previous = clone.previousElementSibling;
    while (
      previous !== null &&
      !(previous instanceof HTMLElement && previous.classList.contains('ax-slide'))
    ) {
      previous = previous.previousElementSibling;
    }
    const target = previous instanceof HTMLElement && !previous.hasAttribute('data-cont') ? previous : null;
    const cloneInner = innerOf(clone);
    if (target !== null && cloneInner !== null) {
      const targetInner = ensureInner(target);
      for (const child of Array.from(cloneInner.children)) {
        if (child.hasAttribute('data-cont-heading') || child.classList.contains('ax-notes')) {
          continue;
        }
        targetInner.appendChild(child);
      }
    }
    clone.remove();
  }
}

function createContinuation(slide: HTMLElement, heading: HTMLElement | undefined): HTMLElement {
  const clone = slide.cloneNode(false) as HTMLElement;
  clone.removeAttribute('id');
  clone.classList.remove('is-current', 'is-next', 'is-prev');
  clone.dataset.cont = '';
  clone.style.removeProperty('--ax-fit');
  const inner = document.createElement('div');
  inner.className = 'ax-slide-inner';
  if (heading !== undefined) {
    const copy = heading.cloneNode(true) as HTMLElement;
    copy.setAttribute('data-cont-heading', '');
    copy.appendChild(document.createTextNode(isChinese() ? '（续）' : ' (cont.)'));
    inner.appendChild(copy);
  }
  clone.appendChild(inner);
  return clone;
}

function splitSlide(slide: HTMLElement): void {
  const heading = headingOf(slide);
  const nodes = contentNodes(slide);
  if (nodes.length <= 1) {
    return;
  }
  const inner = ensureInner(slide);
  const restore = pinFlexibleMinimum(slide);

  try {
    for (const node of nodes) {
      node.remove();
    }

    const headingHeight = measure(slide);
    const blocks: PlanBlock[] = [];
    let previous = headingHeight;
    for (const node of nodes) {
      inner.appendChild(node);
      const current = measure(slide);
      blocks.push({
        height: Math.max(0, current - previous),
        flexible: containsFlexible(node),
      });
      previous = current;
    }
    for (const node of nodes) {
      node.remove();
    }

    const pages = planSection(blocks, AVAILABLE - headingHeight, MIN_FIT);
    if (pages.length <= 1) {
      for (const node of nodes) {
        inner.appendChild(node);
      }
      return;
    }

    let currentSlide: HTMLElement = slide;
    let currentInner: HTMLElement = inner;
    pages.forEach((page, pageIndex) => {
      if (pageIndex > 0) {
        const clone = createContinuation(slide, heading);
        currentSlide.after(clone);
        currentSlide = clone;
        currentInner = ensureInner(clone);
      }
      for (const nodeIndex of page) {
        currentInner.appendChild(nodes[nodeIndex]);
      }
    });
  } finally {
    restore();
  }
}

function fitSlide(slide: HTMLElement): void {
  const inner = ensureInner(slide);
  const height = measureWithFlexibleMinimum(slide);
  if (height <= AVAILABLE) {
    inner.style.removeProperty('--ax-fit');
    return;
  }
  const fit = Math.max(MIN_FIT, Math.min(1, AVAILABLE / height));
  inner.style.setProperty('--ax-fit', String(fit));
}

function updateLetterbox(): void {
  const viewport = window.innerWidth / Math.max(1, window.innerHeight);
  if (Math.abs(viewport - STAGE_RATIO) > 0.01) {
    document.documentElement.dataset.axLetterbox = 'true';
  } else {
    delete document.documentElement.dataset.axLetterbox;
  }
}

function isPhoneLayout(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches;
}

function layout(): void {
  if (activeRoot === null) {
    return;
  }
  const phone = isPhoneLayout();
  if (phone) {
    document.documentElement.dataset.axPhone = 'true';
    document.documentElement.style.removeProperty('--ax-scale');
    delete document.documentElement.dataset.axLetterbox;
  } else {
    delete document.documentElement.dataset.axPhone;
    const scale = Math.min(window.innerWidth / STAGE_WIDTH, window.innerHeight / STAGE_HEIGHT);
    document.documentElement.style.setProperty('--ax-scale', String(scale));
    updateLetterbox();
  }

  restoreContinuations(activeRoot);

  const originals = Array.from(activeRoot.querySelectorAll<HTMLElement>('.ax-slide')).filter(
    (slide) => !slide.hasAttribute('data-cont'),
  );
  if (phone) {
    for (const slide of originals) {
      ensureInner(slide);
      innerOf(slide)?.style.removeProperty('--ax-fit');
    }
    slides = Array.from(activeRoot.querySelectorAll<HTMLElement>('.ax-slide'));
    index = clampIndex(index);
    renderCurrent(false);
    return;
  }

  for (const slide of originals) {
    ensureInner(slide);
    const height = measureWithFlexibleMinimum(slide);
    if (height * MIN_FIT > AVAILABLE && slide.classList.contains('ax-section')) {
      splitSlide(slide);
    }
  }

  slides = Array.from(activeRoot.querySelectorAll<HTMLElement>('.ax-slide'));
  for (const slide of slides) {
    fitSlide(slide);
  }

  index = clampIndex(index);
  renderCurrent(false);
}

function hashIndex(): number | undefined {
  const match = /^(?:slide-)?(\d+)$/.exec(window.location.hash.replace(/^#/, ''));
  if (match === null) {
    return undefined;
  }
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value - 1 : undefined;
}

function updateHash(): void {
  try {
    window.history.replaceState(null, '', `#${index + 1}`);
  } catch {
    return;
  }
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function renderCurrent(animate = true): void {
  slides.forEach((slide, slideIndex) => {
    slide.classList.toggle('is-current', slideIndex === index);
    if (animate && !reducedMotion()) {
      slide.classList.toggle('is-next', slideIndex === index + 1);
      slide.classList.toggle('is-prev', slideIndex === index - 1);
    } else {
      slide.classList.remove('is-next', 'is-prev');
    }
  });

  if (counter !== null) {
    counter.textContent = `${index + 1} / ${slides.length}`;
  }
  updateNotes();
  updateHash();
  onIndexChange?.(index, slides.length);

  if (animate) {
    window.clearTimeout(fadeTimer);
    fadeTimer = window.setTimeout(() => {
      slides.forEach((slide) => slide.classList.remove('is-next', 'is-prev'));
    }, 200);
  }
}

function goTo(next: number): void {
  const target = clampIndex(next);
  if (target === index) {
    return;
  }
  index = target;
  renderCurrent();
}

function next(): void {
  goTo(index + 1);
}

function previous(): void {
  goTo(index - 1);
}

function notesForSlide(): string {
  const slide = slides[index];
  if (slide === undefined) {
    return '';
  }
  return slide.querySelector('.ax-notes')?.textContent?.trim() ?? '';
}

function updateNotes(): void {
  if (notesPanel === null) {
    return;
  }
  const text = notesForSlide();
  notesPanel.textContent = text;
  notesPanel.hidden = !notesVisible || text === '';
}

function toggleNotes(): void {
  notesVisible = !notesVisible;
  if (notesPanel === null) {
    notesPanel = document.createElement('div');
    notesPanel.className = 'ax-notes-panel';
    notesPanel.setAttribute('role', 'status');
    document.body.appendChild(notesPanel);
  }
  updateNotes();
}

function toggleFullscreen(): void {
  if (document.fullscreenElement !== null) {
    void document.exitFullscreen?.();
    return;
  }
  void document.documentElement.requestFullscreen?.();
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }
  if (isEditableTarget(event.target) || isInteractiveTarget(event.target)) {
    return;
  }

  switch (event.key) {
    case 'ArrowRight':
    case ' ':
    case 'Spacebar':
    case 'PageDown':
    case 'Enter':
      event.preventDefault();
      next();
      break;
    case 'ArrowLeft':
    case 'PageUp':
    case 'Backspace':
      event.preventDefault();
      previous();
      break;
    case 'Home':
      event.preventDefault();
      goTo(0);
      break;
    case 'End':
      event.preventDefault();
      goTo(slides.length - 1);
      break;
    case 'f':
    case 'F':
      event.preventDefault();
      toggleFullscreen();
      break;
    case 'n':
    case 'N':
      event.preventDefault();
      toggleNotes();
      break;
    default:
      break;
  }
}

function onClick(event: MouseEvent): void {
  if (isInteractiveTarget(event.target)) {
    return;
  }
  const ratio = event.clientX / Math.max(1, window.innerWidth);
  if (ratio > 0.7) {
    next();
  } else if (ratio < 0.3) {
    previous();
  }
}

function onTouchStart(event: TouchEvent): void {
  const touch = event.touches[0];
  swipe = touch === undefined ? null : { x: touch.clientX, y: touch.clientY };
}

function onTouchEnd(event: TouchEvent): void {
  const start = swipe;
  swipe = null;
  const touch = event.changedTouches[0];
  if (start === null || touch === undefined) {
    return;
  }
  const dx = touch.clientX - start.x;
  const dy = touch.clientY - start.y;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
    if (dx < 0) {
      next();
    } else {
      previous();
    }
  }
}

function onResize(): void {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    layout();
  }, 100);
}

function add<K extends keyof WindowEventMap>(
  target: Window,
  type: K,
  handler: (event: WindowEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): void;
function add<K extends keyof DocumentEventMap>(
  target: Document,
  type: K,
  handler: (event: DocumentEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): void;
function add<K extends keyof HTMLElementEventMap>(
  target: HTMLElement,
  type: K,
  handler: (event: HTMLElementEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): void;
function add(
  target: Window | Document | HTMLElement,
  type: string,
  handler: (event: Event) => void,
  options?: boolean | AddEventListenerOptions,
): void {
  target.addEventListener(type, handler, options);
  listeners.push(() => target.removeEventListener(type, handler, options));
}

export function enterDeck(root: HTMLElement, options: DeckOptions = {}): void {
  if (activeRoot !== null) {
    exitDeck();
  }
  activeRoot = root;
  lang = options.lang ?? 'en';
  onIndexChange = options.onIndexChange;
  notesVisible = false;
  listeners = [];

  const all = Array.from(root.querySelectorAll<HTMLElement>('.ax-slide'));
  for (const slide of all) {
    ensureInner(slide);
  }
  slides = all;
  index = clampIndex(options.start ?? hashIndex() ?? 0);

  counter = document.createElement('div');
  counter.className = 'ax-counter';
  counter.setAttribute('aria-live', 'polite');
  document.body.appendChild(counter);

  add(document, 'keydown', onKeyDown);
  add(window, 'resize', onResize);
  add(root, 'click', onClick);
  add(root, 'touchstart', onTouchStart, { passive: true });
  add(root, 'touchend', onTouchEnd, { passive: true });

  layout();
}

export function exitDeck(): void {
  if (activeRoot === null) {
    return;
  }
  for (const remove of listeners) {
    remove();
  }
  listeners = [];
  window.clearTimeout(fadeTimer);
  window.clearTimeout(resizeTimer);

  restoreContinuations(activeRoot);
  const all = Array.from(activeRoot.querySelectorAll<HTMLElement>('.ax-slide'));
  for (const slide of all) {
    slide.classList.remove('is-current', 'is-next', 'is-prev');
    slide.style.removeProperty('--ax-fit');
    unwrap(slide);
  }

  counter?.remove();
  counter = null;
  notesPanel?.remove();
  notesPanel = null;
  notesVisible = false;
  document.documentElement.style.removeProperty('--ax-scale');
  delete document.documentElement.dataset.axLetterbox;
  delete document.documentElement.dataset.axPhone;
  activeRoot = null;
  slides = [];
  index = 0;
  onIndexChange = undefined;
}

export function currentDeckIndex(): number {
  return index;
}
