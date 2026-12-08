// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { BASE_CSS } from '../src/render/styles.js';

interface StyleRule {
  selector: string;
  style: CSSStyleDeclaration;
}

function mediaRules(condition: RegExp): StyleRule[] {
  const style = document.createElement('style');
  style.textContent = BASE_CSS;
  document.head.appendChild(style);
  const sheet = style.sheet;
  if (sheet === null) {
    throw new Error('stylesheet unavailable');
  }
  const media = Array.from(sheet.cssRules).find(
    (rule): rule is CSSMediaRule =>
      rule instanceof CSSMediaRule && condition.test(rule.conditionText),
  );
  if (media === undefined) {
    return [];
  }
  return Array.from(media.cssRules)
    .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
    .map((rule) => ({ selector: rule.selectorText, style: rule.style }));
}

function compact(value: string): string {
  return value.replace(/\s+/g, '');
}

afterEach(() => {
  document.head.innerHTML = '';
});

describe('mobile toolbar media rules', () => {
  it('hides the more button at 640px and above', () => {
    const rule = mediaRules(/min-width:\s*640px/).find(
      (candidate) => candidate.selector === '.ax-toolbar .ax-toolbar-more',
    );
    expect(rule).toBeDefined();
    expect(rule?.style.getPropertyValue('display')).toBe('none');
  });

  it('renders the more button as a 48px floating button below 640px', () => {
    const rule = mediaRules(/max-width:\s*639px/).find(
      (candidate) => candidate.selector === '.ax-toolbar .ax-toolbar-more',
    );
    expect(rule).toBeDefined();
    const style = rule?.style;
    expect(style?.getPropertyValue('width')).toBe('48px');
    expect(style?.getPropertyValue('height')).toBe('48px');
    expect(style?.getPropertyValue('border-radius')).toBe('50%');
    expect(style?.getPropertyValue('background')).toBe('var(--ax-surface)');
    expect(compact(style?.getPropertyValue('box-shadow') ?? '')).toBe(
      '06px20pxrgb(000/.18)',
    );
    expect(style?.getPropertyValue('position')).toBe('fixed');
    expect(style?.getPropertyValue('z-index')).toBe('60');
    expect(BASE_CSS).toContain('border:1px solid var(--ax-line)');
    expect(BASE_CSS).toContain('right:max(16px,env(safe-area-inset-right))');
    expect(BASE_CSS).toContain('bottom:max(16px,env(safe-area-inset-bottom))');
  });

  it('centers a 22px icon inside the more button', () => {
    const rule = mediaRules(/max-width:\s*639px/).find((candidate) =>
      candidate.selector.includes('.ax-toolbar-more .ax-icon'),
    );
    expect(rule).toBeDefined();
    expect(rule?.style.getPropertyValue('width')).toBe('22px');
    expect(rule?.style.getPropertyValue('height')).toBe('22px');
  });

  it('hides the pill buttons below 640px so they only live in the sheet', () => {
    const rule = mediaRules(/max-width:\s*639px/).find(
      (candidate) => candidate.selector === '.ax-toolbar .ax-toolbar-main',
    );
    expect(rule).toBeDefined();
    expect(rule?.style.getPropertyValue('display')).toBe('none');
  });
});
