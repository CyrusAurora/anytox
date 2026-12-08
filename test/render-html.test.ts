import { describe, expect, it } from 'vitest';
import { renderHtml, serializeDoc } from '../src/render/index.js';
import { THEMES } from '../src/schema.js';
import type { Doc } from '../src/schema.js';

function doc(extra: Partial<Doc> = {}): Doc {
  return {
    v: 1,
    title: 'Hello',
    sections: [{ id: 's1', heading: 'Section', blocks: [{ t: 'p', text: 'Body text' }] }],
    ...extra,
  };
}

function docScript(html: string): string {
  const match = /<script type="application\/json" id="anytox-doc">([\s\S]*?)<\/script>/.exec(html);
  expect(match).not.toBeNull();
  return match?.[1] ?? '';
}

describe('renderHtml document shell', () => {
  it('renders a complete offline-capable HTML file', () => {
    const html = renderHtml(doc({ lang: 'zh-CN', theme: 'ink', view: 'deck' }));

    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="zh-CN" data-theme="ink" data-view="page">');
    expect(html).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain('<title>Hello</title>');
    expect(html).toContain('<style id="anytox-css">');
    expect(html).toContain('<main id="anytox-root"><article class="ax-doc">');
    expect(html).toContain('<script type="application/json" id="anytox-doc">');
    expect(html).toContain('<script id="anytox-runtime">');
    expect(html).toContain('</body></html>');
  });

  it('keeps the stored view in the JSON while first paint is page view', () => {
    const html = renderHtml(doc({ view: 'deck' }));

    expect(html).toContain('data-view="page"');
    expect(JSON.parse(docScript(html)).view).toBe('deck');
  });

  it('uses a supplied runtime and generator', () => {
    const html = renderHtml(doc(), { runtime: 'console.log(1)', generator: 'Test 1.0' });

    expect(html).toContain('<script id="anytox-runtime">console.log(1)</script>');
    expect(html).toContain('<meta name="generator" content="Test 1.0">');
  });
});

describe('renderHtml themes', () => {
  it('includes a CSS block for every theme id', () => {
    for (const theme of THEMES) {
      const html = renderHtml(doc({ theme }));
      expect(html).toContain(`[data-theme="${theme}"]{`);
    }
  });
});

describe('renderHtml description', () => {
  it('prefers the subtitle', () => {
    const html = renderHtml(doc({ subtitle: 'A short *summary*' }));

    expect(html).toContain('<meta name="description" content="A short summary">');
  });

  it('falls back to the first paragraph, plain and at most 160 characters', () => {
    const long = 'word '.repeat(60).trim();
    const html = renderHtml(
      doc({
        sections: [
          { id: 's1', blocks: [{ t: 'p', text: `**${long}**` }] },
          { id: 's2', blocks: [{ t: 'p', text: 'Second' }] },
        ],
      }),
    );
    const match = /<meta name="description" content="([^"]*)">/.exec(html);
    const description = match?.[1] ?? '';

    expect(description.length).toBeLessThanOrEqual(160);
    expect(description.startsWith('word word')).toBe(true);
    expect(description).not.toContain('**');
    expect(description).not.toContain('Second');
  });

  it('omits the meta tag when there is no description', () => {
    const html = renderHtml(doc({ sections: [] }));

    expect(html).not.toContain('<meta name="description"');
  });
});

describe('renderHtml escaping', () => {
  const dangerous = '</script><script>alert(1)</script>';

  it('cannot break out of the JSON script', () => {
    const html = renderHtml(doc({ title: dangerous, subtitle: dangerous }));

    expect(docScript(html)).not.toContain('<');
    expect(docScript(html)).not.toContain('>');
    expect(docScript(html)).not.toContain('&');
    expect(docScript(html)).toContain('\\u003c/script\\u003e');
  });

  it('cannot break out of the rendered body', () => {
    const html = renderHtml(doc({ title: dangerous }));
    const body = /<main id="anytox-root">([\s\S]*?)<\/main>/.exec(html)?.[1] ?? '';

    expect(body).not.toContain('<script>');
    expect(body).not.toContain('</script>');
    expect(body).toContain('&lt;/script&gt;');
  });

  it('serializes line and paragraph separators safely', () => {
    const serialized = serializeDoc(doc({ title: 'a\u2028b\u2029c' }));

    expect(serialized).toContain('\\u2028');
    expect(serialized).toContain('\\u2029');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).not.toContain('\u2029');
  });

  it('has exactly the document and runtime scripts', () => {
    const html = renderHtml(doc({ title: dangerous }));

    expect(html.match(/<script\b/g)).toHaveLength(2);
  });
});

function markupOnly(html: string): string {
  return html
    .replace(/<script id="anytox-runtime">[\s\S]*?<\/script>/, '')
    .replace(/<script type="application\/json" id="anytox-doc">[\s\S]*?<\/script>/, '');
}

function externalRefs(html: string): string[] {
  const markup = markupOnly(html);
  const attrs = [...markup.matchAll(/\b(?:src|href|srcset|action|poster)="([^"]*)"/gi)].map((m) => m[1]);
  const cssUrls = [...markup.matchAll(/url\(\s*['"]?([^'")]*)/gi)].map((m) => m[1]);
  return [...attrs, ...cssUrls].filter((u) => !u.startsWith('#') && !u.startsWith('data:'));
}

describe('renderHtml network isolation', () => {
  it('adds no external resources of its own', () => {
    const html = renderHtml(doc());

    expect(externalRefs(html)).toEqual([]);
    expect(html.toLowerCase()).not.toContain('@import');
    expect(html).not.toMatch(/<link\b/i);
    expect(html.match(/<script\b/g)).toHaveLength(2);
    expect(html).not.toMatch(/<script[^>]+src=/i);
  });

  it('only emits URLs that came from the document', () => {
    const html = renderHtml(
      doc({
        sections: [
          {
            id: 's1',
            blocks: [{ t: 'img', src: 'https://example.org/pic.png', alt: 'Pic' }],
          },
        ],
      }),
    );

    expect(externalRefs(html)).toEqual(['https://example.org/pic.png']);
  });
});
