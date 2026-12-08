import { THEMES } from '../schema.js';
import type { Doc, ThemeId } from '../schema.js';
import { THEME_TOKENS } from '../render/themes.js';
import type { Store } from './state.js';
import { t } from './i18n.js';
import type { IconName } from './icons.js';
import { icons } from './icons.js';

export interface ToolbarContext {
  store: Store<Doc>;
  getView: () => 'page' | 'deck';
  toggleView: () => void;
  toggleEdit: () => void;
  isEditing: () => boolean;
  save: () => void | Promise<void>;
  exportMarkdown: () => void;
  exportJson: () => void;
  print: () => void;
}

export interface ToolbarController {
  element: HTMLElement;
  refresh: () => void;
  show: () => void;
  destroy: () => void;
}

interface MenuPair {
  trigger: HTMLButtonElement;
  menu: HTMLElement;
}

const THEME_LABELS: Record<ThemeId, string> = {
  paper: 'Paper',
  ink: 'Ink',
  studio: 'Studio',
  sage: 'Sage',
  mono: 'Mono',
  dusk: 'Dusk',
};

function swatch(theme: ThemeId): HTMLButtonElement {
  const label = THEME_LABELS[theme];
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ax-swatch';
  button.dataset.action = `theme-${theme}`;
  button.dataset.themeChoice = theme;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', 'false');
  button.title = label;

  const circle = document.createElement('span');
  circle.className = 'ax-swatch-circle';
  circle.style.setProperty('--sw-bg-light', THEME_TOKENS[theme].light.bg);
  circle.style.setProperty('--sw-bg-dark', THEME_TOKENS[theme].dark.bg);
  circle.style.setProperty('--sw-accent-light', THEME_TOKENS[theme].light.accent);
  circle.style.setProperty('--sw-accent-dark', THEME_TOKENS[theme].dark.accent);
  button.appendChild(circle);

  const name = document.createElement('span');
  name.className = 'ax-swatch-name';
  name.textContent = label;
  button.appendChild(name);
  return button;
}

function iconSpan(name: IconName): HTMLElement {
  const span = document.createElement('span');
  span.className = 'ax-icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = icons[name];
  return span;
}

function textSpan(name: string): HTMLElement {
  const span = document.createElement('span');
  span.className = 'ax-label';
  span.dataset.label = name;
  return span;
}

function makeButton(action: string, icon: IconName, text: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.action = action;
  button.appendChild(iconSpan(icon));
  const span = textSpan(action);
  span.textContent = text;
  button.appendChild(span);
  button.title = text;
  button.setAttribute('aria-label', text);
  return button;
}

function makeMenuItem(
  role: 'menuitem' | 'menuitemradio',
  action: string,
  icon: IconName | undefined,
  text: string,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('role', role);
  button.dataset.action = action;
  if (icon !== undefined) {
    button.appendChild(iconSpan(icon));
  }
  const span = document.createElement('span');
  span.className = 'ax-menu-label';
  span.textContent = text;
  button.appendChild(span);
  return button;
}

function setIcon(button: HTMLButtonElement, name: IconName): void {
  const span = button.querySelector('.ax-icon');
  if (span !== null) {
    span.innerHTML = icons[name];
  }
}

function setLabel(button: HTMLElement, text: string): void {
  const span = button.querySelector('.ax-label,.ax-menu-label');
  if (span !== null && span.textContent !== text) {
    span.textContent = text;
  }
  if (button instanceof HTMLButtonElement) {
    button.title = text;
    button.setAttribute('aria-label', text);
  }
}

function menuItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(
    menu.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"]'),
  ).filter((item) => !item.hasAttribute('disabled') && !item.hidden);
}

function remixUrl(doc: Doc): string | undefined {
  const meta = doc.meta as (Doc['meta'] & { remix?: unknown }) | undefined;
  const value = meta?.remix;
  return typeof value === 'string' && /^h(?:ttps):\/\//i.test(value) ? value : undefined;
}

export function mountToolbar(ctx: ToolbarContext): ToolbarController {
  const element = document.createElement('div');
  element.className = 'ax-toolbar';
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', t('toolbar', ctx.store.get().lang));

  const main = document.createElement('div');
  main.className = 'ax-toolbar-main';

  const moreButton = makeButton('more', 'more', t('toolbar', ctx.store.get().lang));
  moreButton.classList.add('ax-toolbar-more');
  moreButton.setAttribute('aria-haspopup', 'true');
  moreButton.setAttribute('aria-expanded', 'false');

  const viewButton = makeButton('view', 'view-deck', t('view', ctx.store.get().lang));
  viewButton.setAttribute('aria-pressed', 'false');

  const themeWrap = document.createElement('div');
  themeWrap.className = 'ax-menu-wrap';
  const themeButton = makeButton('theme', 'palette', t('theme', ctx.store.get().lang));
  themeButton.setAttribute('aria-haspopup', 'menu');
  themeButton.setAttribute('aria-expanded', 'false');
  const themeMenu = document.createElement('div');
  themeMenu.className = 'ax-menu';
  themeMenu.setAttribute('role', 'menu');
  themeMenu.hidden = true;

  const themeSwatches = document.createElement('div');
  themeSwatches.className = 'ax-theme-swatches';
  themeSwatches.setAttribute('role', 'group');
  themeSwatches.setAttribute('aria-label', t('theme', ctx.store.get().lang));
  themeMenu.appendChild(themeSwatches);

  const themeItems = THEMES.map((theme) => {
    const item = swatch(theme);
    themeSwatches.appendChild(item);
    return item;
  });

  themeSwatches.addEventListener('keydown', (event) => {
    const current = themeItems.findIndex((item) => item === document.activeElement);
    let next = current;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = current < 0 ? 0 : (current + 1) % themeItems.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = current < 0 ? 0 : (current - 1 + themeItems.length) % themeItems.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = themeItems.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    themeItems[next]?.focus();
  });

  const shuffleItem = makeMenuItem('menuitem', 'shuffle', 'shuffle', t('shuffle', ctx.store.get().lang));
  themeMenu.appendChild(shuffleItem);

  const separator = document.createElement('div');
  separator.className = 'ax-menu-sep';
  separator.setAttribute('role', 'separator');
  themeMenu.appendChild(separator);

  const modeItems = [
    makeMenuItem('menuitemradio', 'mode-auto', 'monitor', t('auto', ctx.store.get().lang)),
    makeMenuItem('menuitemradio', 'mode-light', 'sun', t('light', ctx.store.get().lang)),
    makeMenuItem('menuitemradio', 'mode-dark', 'moon', t('dark', ctx.store.get().lang)),
  ];
  for (const item of modeItems) {
    item.setAttribute('aria-checked', 'false');
    themeMenu.appendChild(item);
  }
  themeWrap.append(themeButton, themeMenu);

  const editButton = makeButton('edit', 'edit', t('edit', ctx.store.get().lang));
  editButton.setAttribute('aria-pressed', 'false');

  const saveButton = makeButton('save', 'save', t('save', ctx.store.get().lang));

  const exportWrap = document.createElement('div');
  exportWrap.className = 'ax-menu-wrap';
  const exportButton = makeButton('export', 'download', t('export', ctx.store.get().lang));
  exportButton.setAttribute('aria-haspopup', 'menu');
  exportButton.setAttribute('aria-expanded', 'false');
  const exportMenu = document.createElement('div');
  exportMenu.className = 'ax-menu';
  exportMenu.setAttribute('role', 'menu');
  exportMenu.hidden = true;

  const markdownItem = makeMenuItem('menuitem', 'markdown', 'download', t('markdown', ctx.store.get().lang));
  const jsonItem = makeMenuItem('menuitem', 'json', 'save', t('json', ctx.store.get().lang));
  const printItem = makeMenuItem('menuitem', 'print', 'print', t('print', ctx.store.get().lang));
  exportMenu.append(markdownItem, jsonItem, printItem);
  exportWrap.append(exportButton, exportMenu);

  element.append(moreButton, main);
  main.append(viewButton, themeWrap, editButton, saveButton, exportWrap);

  let remixLink: HTMLAnchorElement | null = null;

  function refreshRemix(): void {
    const url = remixUrl(ctx.store.get());
    if (url === undefined) {
      remixLink?.remove();
      remixLink = null;
      return;
    }
    if (remixLink === null) {
      remixLink = document.createElement('a');
      remixLink.className = 'ax-toolbar-link';
      remixLink.dataset.action = 'remix';
      remixLink.target = '_blank';
      remixLink.rel = 'noopener noreferrer';
      remixLink.appendChild(iconSpan('sparkle'));
      remixLink.appendChild(textSpan('makeYourOwn'));
      remixLink.addEventListener('click', () => closeSheet(false));
      main.appendChild(remixLink);
    }
    remixLink.href = url;
    setLabel(remixLink, t('makeYourOwn', ctx.store.get().lang));
  }

  function mode(): 'auto' | 'light' | 'dark' {
    const value = document.documentElement.dataset.mode;
    return value === 'light' || value === 'dark' ? value : 'auto';
  }

  function refresh(): void {
    const doc = ctx.store.get();
    const lang = doc.lang;
    const view = ctx.getView();
    const editing = ctx.isEditing();
    const open = element.classList.contains('is-open');

    element.setAttribute('aria-label', t('toolbar', lang));
    setIcon(moreButton, open ? 'x' : 'more');
    setLabel(moreButton, t(open ? 'close' : 'toolbar', lang));
    viewButton.setAttribute('aria-pressed', String(view === 'deck'));
    setIcon(viewButton, view === 'deck' ? 'view-page' : 'view-deck');
    setLabel(viewButton, t('view', lang));

    editButton.setAttribute('aria-pressed', String(editing));
    setLabel(editButton, editing ? t('done', lang) : t('edit', lang));

    setLabel(themeButton, t('theme', lang));
    themeSwatches.setAttribute('aria-label', t('theme', lang));
    setLabel(saveButton, t('save', lang));
    setLabel(exportButton, t('export', lang));
    setLabel(shuffleItem, t('shuffle', lang));
    setLabel(modeItems[0], t('auto', lang));
    setLabel(modeItems[1], t('light', lang));
    setLabel(modeItems[2], t('dark', lang));
    setLabel(markdownItem, t('markdown', lang));
    setLabel(jsonItem, t('json', lang));
    setLabel(printItem, t('print', lang));

    const theme = doc.theme ?? 'paper';
    for (const item of themeItems) {
      item.setAttribute('aria-pressed', String(item.dataset.themeChoice === theme));
    }
    const currentMode = mode();
    modeItems[0].setAttribute('aria-checked', String(currentMode === 'auto'));
    modeItems[1].setAttribute('aria-checked', String(currentMode === 'light'));
    modeItems[2].setAttribute('aria-checked', String(currentMode === 'dark'));

    refreshRemix();
  }

  const pairs: MenuPair[] = [
    { trigger: themeButton, menu: themeMenu },
    { trigger: exportButton, menu: exportMenu },
  ];

  function closeMenu(pair: MenuPair, focusTrigger: boolean): void {
    if (pair.menu.hidden) {
      return;
    }
    pair.menu.hidden = true;
    pair.trigger.setAttribute('aria-expanded', 'false');
    if (focusTrigger) {
      pair.trigger.focus();
    }
  }

  function closeAll(focusTrigger: boolean): void {
    for (const pair of pairs) {
      closeMenu(pair, focusTrigger);
    }
  }

  function openMenu(pair: MenuPair): void {
    closeAll(false);
    pair.menu.hidden = false;
    pair.trigger.setAttribute('aria-expanded', 'true');
    const first = pair.menu.querySelector<HTMLElement>('.ax-swatch') ?? menuItems(pair.menu)[0];
    first?.focus();
  }

  function sheetOpen(): boolean {
    return element.classList.contains('is-open');
  }

  function closeSheet(focusTrigger: boolean): void {
    if (!sheetOpen()) {
      return;
    }
    closeAll(false);
    element.classList.remove('is-open');
    moreButton.setAttribute('aria-expanded', 'false');
    setIcon(moreButton, 'more');
    setLabel(moreButton, t('toolbar', ctx.store.get().lang));
    if (focusTrigger) {
      moreButton.focus();
    }
  }

  function openSheet(): void {
    closeAll(false);
    element.classList.add('is-open');
    moreButton.setAttribute('aria-expanded', 'true');
    setIcon(moreButton, 'x');
    setLabel(moreButton, t('close', ctx.store.get().lang));
  }

  function setTheme(theme: ThemeId): void {
    const doc = ctx.store.get();
    if (doc.theme === theme) {
      return;
    }
    ctx.store.set({ ...doc, theme });
  }

  function shuffle(): void {
    const current = ctx.store.get().theme ?? 'paper';
    const options = THEMES.filter((theme) => theme !== current);
    const pick = options[Math.floor(Math.random() * options.length)] ?? 'paper';
    setTheme(pick);
  }

  function setMode(next: 'auto' | 'light' | 'dark'): void {
    if (next === 'auto') {
      delete document.documentElement.dataset.mode;
    } else {
      document.documentElement.dataset.mode = next;
    }
    refresh();
  }

  for (const pair of pairs) {
    pair.trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      if (pair.menu.hidden) {
        openMenu(pair);
      } else {
        closeMenu(pair, true);
      }
    });
    pair.trigger.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openMenu(pair);
      }
    });
    pair.menu.addEventListener('keydown', (event) => {
      const items = menuItems(pair.menu);
      const active = document.activeElement;
      const current = items.findIndex((item) => item === active);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[(current + 1) % items.length]?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[(current - 1 + items.length) % items.length]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1]?.focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(pair, true);
      }
    });
  }

  themeMenu.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const item = target.closest<HTMLElement>('[data-theme-choice],[data-action="shuffle"],[data-action^="mode-"]');
    if (item === null) {
      return;
    }
    if (item.dataset.themeChoice !== undefined) {
      setTheme(item.dataset.themeChoice as ThemeId);
    } else if (item.dataset.action === 'shuffle') {
      shuffle();
    } else if (item.dataset.action === 'mode-auto') {
      setMode('auto');
    } else if (item.dataset.action === 'mode-light') {
      setMode('light');
    } else if (item.dataset.action === 'mode-dark') {
      setMode('dark');
    }
    closeMenu({ trigger: themeButton, menu: themeMenu }, true);
    closeSheet(false);
  });

  exportMenu.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const item = target.closest<HTMLElement>('[data-action]');
    if (item === null) {
      return;
    }
    if (item.dataset.action === 'markdown') {
      ctx.exportMarkdown();
    } else if (item.dataset.action === 'json') {
      ctx.exportJson();
    } else if (item.dataset.action === 'print') {
      ctx.print();
    }
    closeMenu({ trigger: exportButton, menu: exportMenu }, true);
    closeSheet(false);
  });

  moreButton.addEventListener('click', (event) => {
    event.stopPropagation();
    if (sheetOpen()) {
      closeSheet(true);
    } else {
      openSheet();
    }
  });

  viewButton.addEventListener('click', () => {
    ctx.toggleView();
    refresh();
    closeSheet(false);
  });

  editButton.addEventListener('click', () => {
    ctx.toggleEdit();
    refresh();
    closeSheet(false);
  });

  saveButton.addEventListener('click', () => {
    void ctx.save();
    closeSheet(false);
  });

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }
    for (const pair of pairs) {
      if (!pair.menu.hidden && !pair.menu.contains(target) && !pair.trigger.contains(target)) {
        closeMenu(pair, false);
      }
    }
    if (sheetOpen() && !element.contains(target)) {
      closeSheet(false);
    }
  };

  const onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      closeAll(true);
      closeSheet(true);
    }
  };

  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const narrow =
    typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 639px)') : null;
  const onNarrowChange = (event: MediaQueryListEvent): void => {
    if (!event.matches) {
      closeSheet(false);
    }
  };
  if (narrow !== null && typeof narrow.addEventListener === 'function') {
    narrow.addEventListener('change', onNarrowChange);
  }
  let idleTimer: number | undefined;

  function scheduleIdle(): void {
    window.clearTimeout(idleTimer);
    if (coarse) {
      element.classList.remove('is-idle');
      return;
    }
    idleTimer = window.setTimeout(() => {
      element.classList.add('is-idle');
    }, 2500);
  }

  function wake(): void {
    element.classList.remove('is-idle');
    scheduleIdle();
  }

  const onPointerMove = (event: PointerEvent): void => {
    window.clearTimeout(idleTimer);
    if (event.clientY <= 120 || (event.target instanceof Node && element.contains(event.target))) {
      element.classList.remove('is-idle');
    }
    scheduleIdle();
  };

  const onFocusIn = (): void => {
    wake();
  };

  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('keydown', onDocumentKeyDown);
  document.addEventListener('pointermove', onPointerMove);
  element.addEventListener('focusin', onFocusIn);

  document.body.appendChild(element);
  refresh();
  scheduleIdle();

  return {
    element,
    refresh,
    show(): void {
      wake();
    },
    destroy(): void {
      window.clearTimeout(idleTimer);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onDocumentKeyDown);
      document.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('focusin', onFocusIn);
      if (narrow !== null && typeof narrow.removeEventListener === 'function') {
        narrow.removeEventListener('change', onNarrowChange);
      }
      element.remove();
    },
  };
}
