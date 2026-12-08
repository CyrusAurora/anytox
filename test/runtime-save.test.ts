import { describe, expect, it } from 'vitest';
import { buildFile, fileNameFor } from '../src/runtime/save.js';
import type { Doc } from '../src/schema.js';

function sampleDoc(): Doc {
  return {
    v: 1,
    title: 'Saved Doc',
    lang: 'en',
    theme: 'paper',
    sections: [{ id: 's1', heading: 'Section', blocks: [{ t: 'p', text: 'Body' }] }],
  };
}

function docFromHtml(html: string): Doc {
  const match = /<script type="application\/json" id="anytox-doc">([\s\S]*?)<\/script>/.exec(html);
  expect(match).not.toBeNull();
  return JSON.parse(match?.[1] ?? '{}') as Doc;
}

describe('buildFile', () => {
  it('builds a complete file using the supplied css and runtime', () => {
    const html = buildFile({ css: 'body{}', runtime: 'console.log(1)', doc: sampleDoc() });

    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<style id="anytox-css">body{}</style>');
    expect(html).toContain('<script id="anytox-runtime">console.log(1)</script>');
    expect(html).toContain('<main id="anytox-root"><article class="ax-doc">');
    expect(html).toContain('<title>Saved Doc</title>');
    expect(html.endsWith('</body></html>')).toBe(true);
  });

  it('round trips the document through the JSON script', () => {
    const doc = sampleDoc();
    expect(docFromHtml(buildFile({ css: '', runtime: '', doc }))).toEqual(doc);
  });

  it('adds data-mode only for an explicit light or dark mode', () => {
    const base = buildFile({ css: '', runtime: '', doc: sampleDoc() });
    expect(base).toContain('data-view="page">');
    expect(base).not.toContain('data-mode=');

    expect(buildFile({ css: '', runtime: '', doc: sampleDoc(), mode: 'dark' })).toContain(
      'data-view="page" data-mode="dark">',
    );
    expect(buildFile({ css: '', runtime: '', doc: sampleDoc(), mode: 'light' })).toContain(
      'data-view="page" data-mode="light">',
    );
  });
});

describe('fileNameFor', () => {
  it('turns spaces into dashes and keeps letters and digits', () => {
    expect(fileNameFor({ v: 1, title: 'Quarterly Report 2026', sections: [] })).toBe(
      'Quarterly-Report-2026.html',
    );
  });

  it('keeps CJK characters', () => {
    expect(fileNameFor({ v: 1, title: '中文 报告', sections: [] })).toBe('中文-报告.html');
  });

  it('removes unsafe characters and collapses dashes', () => {
    expect(fileNameFor({ v: 1, title: '  a///b   c  ', sections: [] })).toBe('ab-c.html');
  });

  it('limits the name to 80 characters plus the extension', () => {
    const name = fileNameFor({ v: 1, title: 'a'.repeat(100), sections: [] });
    expect(name).toBe(`${'a'.repeat(80)}.html`);
  });

  it('falls back to anytox.html for an unusable title', () => {
    expect(fileNameFor({ v: 1, title: '///', sections: [] })).toBe('anytox.html');
  });
});
