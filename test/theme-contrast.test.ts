import { describe, expect, it } from 'vitest';
import { THEME_TOKENS } from '../src/render/themes.js';
import { THEMES } from '../src/schema.js';
import type { ThemeId } from '../src/schema.js';

type Rgb = [number, number, number];

function rgb(hex: string): Rgb {
  const value = hex.replace('#', '');
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const light = Math.max(luminance(a), luminance(b));
  const dark = Math.min(luminance(a), luminance(b));
  return (light + 0.05) / (dark + 0.05);
}

describe('theme contrast', () => {
  for (const theme of THEMES) {
    for (const mode of ['light', 'dark'] as const) {
      it(`${theme} ${mode} meets WCAG AA`, () => {
        const tokens = THEME_TOKENS[theme as ThemeId][mode];
        expect(contrast(tokens.text, tokens.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(tokens.text, tokens.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(tokens.muted, tokens.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(tokens.accentText, tokens.accent)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(tokens.accent, tokens.bg)).toBeGreaterThanOrEqual(3);
      });
    }
  }
});
