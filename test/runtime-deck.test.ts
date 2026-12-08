// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enterDeck, exitDeck, planSection, planSlides, chartBox, deckChartHeight } from '../src/runtime/deck.js';
import { renderBody } from '../src/render/blocks.js';

const AVAILABLE = 720 - 64 * 2;
const MIN_FIT = 0.75;

function rect(height: number): DOMRect {
  return {
    height,
    width: 1000,
    top: 0,
    left: 0,
    right: 1000,
    bottom: height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect;
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.tagName === 'H2') {
      return rect(50);
    }
    if (this.tagName === 'P') {
      return rect(100);
    }
    return rect(0);
  });
});

afterEach(() => {
  exitDeck();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  delete document.documentElement.dataset.view;
  delete document.documentElement.dataset.axPhone;
});

function phoneMedia(query: string): MediaQueryList {
  return {
    matches: query === '(max-width: 699px) and (orientation: portrait)',
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}

function longSection(paragraphs: number, lang = 'en'): HTMLElement {
  document.documentElement.dataset.view = 'deck';
  const body = Array.from({ length: paragraphs }, (_value, index) => `<p>Paragraph ${index + 1}</p>`).join('');
  document.body.innerHTML = `<main id="anytox-root"><section class="ax-section ax-slide" id="s1" data-sid="s1"><h2>Heading</h2>${body}</section></main>`;
  return document.getElementById('anytox-root') as HTMLElement;
}

function contentHeight(slide: Element): number {
  const inner = slide.querySelector('.ax-slide-inner');
  if (inner === null) {
    return 0;
  }
  let total = 0;
  for (const child of Array.from(inner.children)) {
    if (child.tagName === 'H2') {
      total += 50;
    } else if (child.tagName === 'P') {
      total += 100;
    }
  }
  return total;
}

describe('planSlides', () => {
  it('returns no pages for an empty slide', () => {
    expect(planSlides([], AVAILABLE, MIN_FIT)).toEqual([]);
  });

  it('groups twenty paragraphs into pages that fit at the minimum scale', () => {
    const pages = planSlides(Array.from({ length: 20 }, () => 100), AVAILABLE, MIN_FIT);
    const capacity = AVAILABLE / MIN_FIT;

    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages.flat()).toEqual(Array.from({ length: 20 }, (_value, index) => index));
    for (const page of pages) {
      expect(page.length * 100).toBeLessThanOrEqual(capacity);
    }
  });

  it('keeps oversized blocks on their own page and tolerates bad scale', () => {
    const pages = planSlides([2000, 10], AVAILABLE, 0);
    expect(pages).toEqual([[0], [1]]);
  });

  it('clamps invalid and negative heights', () => {
    expect(planSlides([Number.NaN, -5, 100], 100, 1)).toEqual([[0, 1, 2]]);
  });
});

describe('planSection', () => {
  it('keeps stats, a chart and a table on one slide when the chart is at its minimum height', () => {
    const blocks = [
      { height: 180, flexible: false },
      { height: 520, flexible: true },
      { height: 240, flexible: false },
    ];

    expect(planSection(blocks, AVAILABLE, MIN_FIT)).toEqual([[0, 1, 2]]);
  });

  it('splits twenty paragraphs into pages that fit at the minimum scale', () => {
    const blocks = Array.from({ length: 20 }, () => ({ height: 100, flexible: false }));
    const pages = planSection(blocks, AVAILABLE, MIN_FIT);
    const capacity = AVAILABLE / MIN_FIT;

    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages.flat()).toEqual(Array.from({ length: 20 }, (_value, index) => index));
    for (const page of pages) {
      expect(page.length * 100).toBeLessThanOrEqual(capacity);
    }
  });

  it('counts a chart at 200px even when it still carries its previous rendered height', () => {
    const blocks = [
      { height: 100, flexible: false },
      { height: 1200, flexible: true },
      { height: 100, flexible: false },
    ];

    expect(planSection(blocks, AVAILABLE, MIN_FIT)).toEqual([[0, 1, 2]]);
  });

  it('never leaves a flexible-only slide without a chart', () => {
    const blocks = Array.from({ length: 20 }, () => ({ height: 900, flexible: true }));
    const pages = planSection(blocks, AVAILABLE, MIN_FIT);

    expect(pages.flat()).toEqual(Array.from({ length: 20 }, (_value, index) => index));
    for (const page of pages) {
      expect(page.length).toBeGreaterThanOrEqual(1);
      expect(page.length * 200).toBeLessThanOrEqual(AVAILABLE / MIN_FIT);
    }
  });
});

describe('chartBox', () => {
  it('uses the measured figure size after layout', () => {
    expect(chartBox(800, 320)).toEqual({ width: 800, height: 320 });
  });

  it('keeps chart height at least 200px and width at least 120px', () => {
    expect(chartBox(50, 100)).toEqual({ width: 120, height: 200 });
  });

  it('falls back to a readable width and ratio for unavailable measurements', () => {
    expect(chartBox(0, 0)).toEqual({ width: 640, height: 358 });
    expect(chartBox(Number.NaN, Number.NaN)).toEqual({ width: 640, height: 358 });
  });

  it('keeps a deck chart above 35% of a 720px slide when given that space', () => {
    expect(chartBox(800, 252).height).toBeGreaterThanOrEqual(720 * 0.35);
  });
});

describe('deckChartHeight', () => {
  it('uses the remaining slide height for a single chart', () => {
    expect(deckChartHeight(592, [100], 0, 1)).toBe(492);
  });

  it('subtracts the gaps between the other blocks and the chart', () => {
    expect(deckChartHeight(600, [100, 100], 20, 1)).toBe(360);
  });

  it('splits the available height equally between charts', () => {
    expect(deckChartHeight(600, [], 0, 2)).toBe(300);
    expect(deckChartHeight(600, [100], 20, 2)).toBe(230);
  });

  it('clamps the result to the readable chart range', () => {
    expect(deckChartHeight(100, [], 0, 1)).toBe(200);
    expect(deckChartHeight(2000, [], 0, 1)).toBe(520);
  });

  it('tolerates invalid measurements and counts', () => {
    expect(deckChartHeight(Number.NaN, [Number.NaN, -10], Number.NaN, 0)).toBe(200);
    expect(deckChartHeight(600, [], 0, Number.NaN)).toBe(520);
  });
});

describe('deck splitting', () => {
  it('splits a section of twenty paragraphs into continuation slides', () => {
    const root = longSection(20);
    enterDeck(root, { lang: 'en' });

    const slides = Array.from(root.querySelectorAll('.ax-slide'));
    expect(slides.length).toBeGreaterThanOrEqual(2);
    for (const slide of slides) {
      expect(contentHeight(slide)).toBeLessThanOrEqual(AVAILABLE / MIN_FIT);
    }
    expect(slides[1].textContent).toContain('(cont.)');
  });

  it('ignores display:none blocks when measuring and planning', () => {
    document.documentElement.dataset.view = 'deck';
    const paragraphs = Array.from(
      { length: 7 },
      (_value, index) => `<p>Paragraph ${index + 1}</p>`,
    ).join('');
    document.body.innerHTML = `<main id="anytox-root"><section class="ax-section ax-slide" id="s1" data-sid="s1"><h2>Heading</h2>${paragraphs}<p style="display:none">Hidden</p></section></main>`;
    const root = document.getElementById('anytox-root') as HTMLElement;

    enterDeck(root, { lang: 'en' });

    expect(root.querySelectorAll('.ax-slide')).toHaveLength(1);
  });

  it('uses the Chinese continuation heading', () => {
    const root = longSection(20, 'zh-CN');
    enterDeck(root, { lang: 'zh-CN' });

    const slides = Array.from(root.querySelectorAll('.ax-slide'));
    expect(slides.length).toBeGreaterThanOrEqual(2);
    expect(slides[1].textContent).toContain('（续）');
  });

  it('keeps phone portrait slides whole and unscaled so they can scroll', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => phoneMedia(query));
    const root = longSection(20);

    enterDeck(root, { lang: 'en' });

    expect(root.querySelectorAll('.ax-slide')).toHaveLength(1);
    expect(document.documentElement.dataset.axPhone).toBe('true');
    expect(document.documentElement.style.getPropertyValue('--ax-scale')).toBe('');
    const inner = root.querySelector<HTMLElement>('.ax-slide-inner');
    expect(inner?.style.getPropertyValue('--ax-fit')).toBe('');
  });

  it('shows a short headingless first section as a title lede instead of a slide', () => {
    document.documentElement.dataset.view = 'deck';
    document.body.innerHTML = `<main id="anytox-root">${renderBody({
      v: 1,
      title: 'Deck',
      subtitle: 'Subtitle',
      sections: [
        { id: 's1', blocks: [{ t: 'p', text: 'Short intro.' }] },
        { id: 's2', heading: 'Two', blocks: [{ t: 'p', text: 'Body' }] },
      ],
    })}</main>`;
    const root = document.getElementById('anytox-root') as HTMLElement;

    enterDeck(root, { lang: 'en' });

    expect(root.querySelectorAll('.ax-slide')).toHaveLength(2);
    expect(root.querySelector('#s1')?.classList.contains('ax-slide')).toBe(false);
    expect(root.querySelector('.ax-title .ax-lede')?.textContent).toBe('Short intro.');
  });
});
