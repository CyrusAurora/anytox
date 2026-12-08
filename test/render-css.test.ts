import { describe, expect, it } from 'vitest';
import { BASE_CSS } from '../src/render/styles.js';
import { THEME_CSS } from '../src/render/themes.js';

const THEMES = ['paper', 'ink', 'studio', 'sage', 'mono', 'dusk'] as const;

const REQUIRED_VARS = [
  '--ax-bg',
  '--ax-surface',
  '--ax-text',
  '--ax-muted',
  '--ax-line',
  '--ax-accent',
  '--ax-accent-text',
  '--ax-c1',
  '--ax-c2',
  '--ax-c3',
  '--ax-c4',
  '--ax-c5',
  '--ax-c6',
  '--ax-font-body',
  '--ax-font-head',
  '--ax-font-mono',
  '--ax-radius',
  '--ax-head-weight',
  '--ax-head-tracking',
];

interface Rule {
  selector: string;
  body: string;
  inDarkMedia: boolean;
}

function matchBrace(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') {
      depth += 1;
    } else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return css.length;
}

function parseRules(css: string, inDarkMedia = false): Rule[] {
  const rules: Rule[] = [];
  let index = 0;
  while (index < css.length) {
    const open = css.indexOf('{', index);
    if (open === -1) {
      break;
    }
    const selector = css.slice(index, open).trim();
    const close = matchBrace(css, open);
    const body = css.slice(open + 1, close);
    if (selector.startsWith('@media')) {
      const dark = inDarkMedia || /prefers-color-scheme:\s*dark/.test(selector);
      rules.push(...parseRules(body, dark));
    } else if (selector !== '') {
      rules.push({ selector, body, inDarkMedia });
    }
    index = close + 1;
  }
  return rules;
}

function varsIn(cssText: string): Set<string> {
  const found = new Set<string>();
  for (const match of cssText.matchAll(/(--ax-[a-z0-9-]+)\s*:/g)) {
    found.add(match[1]);
  }
  return found;
}

function missingVars(cssText: string): string[] {
  const vars = varsIn(cssText);
  return REQUIRED_VARS.filter((name) => !vars.has(name));
}

const RULES = parseRules(THEME_CSS);

function lightRule(theme: string): Rule | undefined {
  return RULES.find((rule) => rule.selector === `[data-theme="${theme}"]`);
}

function darkRules(theme: string): Rule[] {
  return RULES.filter(
    (rule) =>
      rule.selector.includes(`[data-theme="${theme}"]`) &&
      (rule.inDarkMedia || rule.selector.includes('[data-mode=dark]')),
  );
}

describe('THEME_CSS', () => {
  it('emits a CSS block for every theme id', () => {
    for (const theme of THEMES) {
      expect(THEME_CSS).toContain(`[data-theme="${theme}"]{`);
      expect(THEME_CSS).toContain(`[data-theme="${theme}"][data-mode=dark]{`);
    }
  });

  for (const theme of THEMES) {
    it(`${theme} defines every variable in light mode`, () => {
      const rule = lightRule(theme);
      expect(rule, `missing light block for ${theme}`).toBeDefined();
      expect(missingVars(rule?.body ?? '')).toEqual([]);
    });

    it(`${theme} defines every variable in both dark mechanisms`, () => {
      const rules = darkRules(theme);
      const viaMedia = rules.filter((rule) => rule.inDarkMedia);
      const viaMode = rules.filter((rule) => rule.selector.includes('[data-mode=dark]'));
      expect(viaMedia.length).toBeGreaterThan(0);
      expect(viaMode.length).toBeGreaterThan(0);
      for (const rule of [...viaMedia, ...viaMode]) {
        expect(missingVars(rule.body)).toEqual([]);
      }
    });
  }

  it('dark values follow prefers-color-scheme unless data-mode=light', () => {
    for (const theme of THEMES) {
      expect(
        THEME_CSS.includes(
          `@media (prefers-color-scheme: dark){[data-theme="${theme}"]:not([data-mode=light]){`,
        ),
      ).toBe(true);
      expect(THEME_CSS.includes(`[data-theme="${theme}"][data-mode=dark]{`)).toBe(true);
    }
  });

  it('studio defines a second accent in every mode', () => {
    const vars = [
      ...[lightRule('studio')?.body ?? ''],
      ...darkRules('studio').map((rule) => rule.body),
    ].map(varsIn);
    expect(vars.length).toBeGreaterThanOrEqual(3);
    for (const set of vars) {
      expect(set.has('--ax-accent-2')).toBe(true);
    }
  });
});

describe('BASE_CSS', () => {
  it('contains print rules', () => {
    expect(BASE_CSS).toContain('@media print');
  });

  it('contains reduced-motion rules', () => {
    expect(BASE_CSS).toContain('prefers-reduced-motion:reduce');
  });

  it('declares the 17px base size and CJK line height', () => {
    expect(BASE_CSS).toContain('font-size:17px');
    expect(BASE_CSS).toContain(':lang(zh)');
  });

  it('hides deck slides until they are current', () => {
    const deckRule = BASE_CSS.match(/\[data-view=deck\] \.ax-title,[\s\S]*?\{([\s\S]*?)\}/);
    expect(deckRule?.[1]).toContain('display:none');
    expect(BASE_CSS).toContain('.ax-title.is-current');
    expect(BASE_CSS).toContain('.ax-section.is-current');
  });
});

describe('CSS safety', () => {
  const all = `${THEME_CSS}\n${BASE_CSS}`;

  it('has no url() references', () => {
    expect(all.toLowerCase()).not.toContain('url(');
  });

  it('has no @import', () => {
    expect(all.toLowerCase()).not.toContain('@import');
  });

  it('has no network references', () => {
    expect(all.toLowerCase()).not.toContain('http');
  });
});

describe('THEME_CSS chart colors', () => {
  function valueOf(body: string, name: string): string | undefined {
    return new RegExp(`${name}:([^;]+)`).exec(body)?.[1];
  }

  it('uses the accent as the first chart color except where a theme supplies its own ramp', () => {
    for (const theme of THEMES) {
      const rules = [lightRule(theme), ...darkRules(theme)].filter(
        (rule): rule is Rule => rule !== undefined,
      );
      expect(rules.length).toBeGreaterThanOrEqual(3);
      for (const rule of rules) {
        const dark = rule.inDarkMedia || rule.selector.includes('[data-mode=dark]');
        const expected =
          theme === 'mono' ? (dark ? '#ff4d40' : '#e10600') : valueOf(rule.body, '--ax-accent');
        expect(valueOf(rule.body, '--ax-c1')).toBe(expected);
      }
    }
  });
});

describe('BASE_CSS visual review rules', () => {
  it('styles stats as a responsive grid with accented positive changes', () => {
    expect(BASE_CSS).toContain(
      '.ax-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:1rem 2rem',
    );
    expect(BASE_CSS).toContain('.ax-l-grid .ax-stats{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))');
    expect(BASE_CSS).toContain('.ax-stat .ax-stat-label.ax-latin{text-transform:uppercase;letter-spacing:.04em}');
    expect(BASE_CSS).toContain('.ax-stat .ax-stat-value.ax-stat-up{color:var(--ax-accent)}');
    expect(BASE_CSS).toContain('.ax-stat .ax-stat-value.ax-stat-down{color:var(--ax-muted)}');
  });

  it('styles tables without zebra rows and hides extra rows until opened', () => {
    expect(BASE_CSS).toContain('.ax-table-wrap{display:block;width:100%;overflow-x:auto');
    expect(BASE_CSS).toContain('.ax-table-wrap .ax-rest{display:none}');
    expect(BASE_CSS).toContain('.ax-table-wrap:has(.ax-more[open]) .ax-rest{display:table-row}');
    expect(BASE_CSS).toContain('.ax-table-wrap th.num{text-align:right');
    expect(BASE_CSS).not.toContain('tbody tr:nth-child(even)');
  });

  it('uses a different section separator per theme', () => {
    expect(BASE_CSS).toContain('[data-theme=paper] .ax-section > h2::before{content:"";display:block;width:40px;height:2px;background:var(--ax-accent)');
    expect(BASE_CSS).toContain('[data-theme=ink] .ax-section > h2::before{content:counter(ax-section,decimal-leading-zero)');
    expect(BASE_CSS).toContain('[data-theme=studio] .ax-section > h2{border-top:2px solid var(--ax-text)');
    expect(BASE_CSS).toContain('[data-view=page] .ax-section{margin:0 0 4.5rem}');
    expect(BASE_CSS).toContain('.ax-section > h2{font-size:1.6rem;margin:0 0 1.25rem}');
  });

  it('styles callouts, quotes, code blocks, and nested lists', () => {
    expect(BASE_CSS).toContain('blockquote{margin:0 0 1.25rem;padding-left:1.25rem;border-left:3px solid var(--ax-accent)');
    expect(BASE_CSS).toContain('[data-theme=paper] blockquote{font-family:var(--ax-font-head)}');
    expect(BASE_CSS).toContain('.ax-callout-label{display:block;color:var(--ax-tone);font-size:.78rem;font-weight:600');
    expect(BASE_CSS).toContain('pre{font-family:var(--ax-font-mono);font-size:.86rem;line-height:1.6');
    expect(BASE_CSS).toContain('padding:1rem 1.25rem');
    expect(BASE_CSS).toContain('ul>li::before{content:"";position:absolute;left:-1em;top:.62em;width:6px;height:6px;border-radius:50%;background:var(--ax-accent)}');
    expect(BASE_CSS).toContain('ol>li::before{content:counter(ax-li)');
    expect(BASE_CSS).toContain('.ax-sublist{');
  });

  it('stacks split layouts and keeps the visual column wider on desktop', () => {
    expect(BASE_CSS).toContain('grid-template-columns:minmax(0,1fr) minmax(0,1.1fr)');
    expect(BASE_CSS).toContain('.ax-l-split > .ax-split-visual{grid-column:2');
    expect(BASE_CSS).toContain('.ax-split-visual{margin-top:1.25rem}');
  });

  it('adapts the page for narrow screens', () => {
    expect(BASE_CSS).toContain('@media (max-width:480px)');
    expect(BASE_CSS).toContain('[data-view=page] .ax-doc{padding:20px}');
    expect(BASE_CSS).toContain('[data-view=page] .ax-title h1{font-size:2rem}');
    expect(BASE_CSS).toContain('.ax-stat .ax-stat-value{font-size:1.75rem}');
    expect(BASE_CSS).toContain('.ax-table-wrap{max-width:100%}');
  });

  it('keeps deck section headings at 3rem inside the slide wrapper', () => {
    expect(BASE_CSS).toContain(
      '[data-view=deck] .ax-section .ax-slide-inner > h2{font-size:3rem',
    );
    expect(BASE_CSS).toContain('[data-view=deck] .ax-title h1{font-size:4.5rem');
  });

  it('hides charted tables in deck view but keeps them for print', () => {
    expect(BASE_CSS).toContain(
      '[data-view=deck] .ax-table-wrap[data-charted]{display:none}',
    );
    const print = BASE_CSS.slice(BASE_CSS.indexOf('@media print'));
    expect(print).toContain('[data-view=deck] .ax-table-wrap[data-charted]{display:block!important}');
  });

  it('keeps deck charts at their explicit height instead of stretching', () => {
    expect(BASE_CSS).toContain('[data-view=deck] .ax-chart{flex:none;min-height:0}');
    expect(BASE_CSS).not.toContain('[data-view=deck] .ax-chart svg');
  });

  it('switches diagram direction with a container query and never scrolls sideways', () => {
    expect(BASE_CSS).toContain('.ax-diagram-wrap{display:block;width:100%;max-width:100%;container-type:inline-size');
    expect(BASE_CSS).toContain('@container (max-width:559.98px){.ax-diagram-lr{display:none}}');
    expect(BASE_CSS).toContain('@container (min-width:560px){.ax-diagram-td{display:none}}');
    expect(BASE_CSS).not.toContain('min-width:var(--ax-diagram-width');
    expect(BASE_CSS).not.toMatch(/\.ax-diagram-wrap\{[^}]*overflow-x/);
  });

  it('lets deck diagrams fill the free slide area and hides the alternate layout', () => {
    expect(BASE_CSS).toContain('[data-view=deck] .ax-diagram-wrap{display:flex;margin:0}');
    expect(BASE_CSS).toContain(
      '[data-view=deck] .ax-diagram{flex:1 1 auto;width:100%;height:100%',
    );
    expect(BASE_CSS).toContain('[data-view=deck] .ax-diagram-td{display:none}');
    expect(BASE_CSS).toContain('[data-view=deck] .ax-img img{max-height:100%}');
  });

  it('styles the mobile toolbar as a safe-area floating button and bottom sheet', () => {
    expect(BASE_CSS).toContain('@media (max-width:639px)');
    expect(BASE_CSS).toContain('right:max(16px,env(safe-area-inset-right))');
    expect(BASE_CSS).toContain('bottom:max(16px,env(safe-area-inset-bottom))');
    expect(BASE_CSS).toContain('width:48px');
    expect(BASE_CSS).toContain('border-radius:16px 16px 0 0');
    expect(BASE_CSS).toContain('min-height:44px');
  });

  it('shows the deck lede below the title at 1.5rem muted', () => {
    expect(BASE_CSS).toContain('.ax-lede{display:none}');
    expect(BASE_CSS).toContain(
      '[data-view=deck] .ax-lede{display:block;font-size:1.5rem;color:var(--ax-muted)',
    );
  });
});
