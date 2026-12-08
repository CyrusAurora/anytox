import { describe, expect, it } from 'vitest';
import { renderBody } from '../src/render/blocks.js';
import type { Doc, Section } from '../src/schema.js';

function docWith(section: Section, extra: Partial<Doc> = {}): Doc {
  return {
    v: 1,
    title: 'Title',
    sections: [section],
    ...extra,
  };
}

function section(blocks: Section['blocks'], layout?: Section['layout']): Section {
  return { id: 's1', heading: 'Heading', blocks, ...(layout === undefined ? {} : { layout }) };
}

describe('renderBody title and meta', () => {
  it('renders the title header with data paths and metadata', () => {
    const html = renderBody({
      v: 1,
      title: 'A <b>title</b>',
      subtitle: 'A *subtitle*',
      meta: { author: 'Ada', date: '2026', source: 'ignored' },
      sections: [],
    });

    expect(html.startsWith('<article class="ax-doc">')).toBe(true);
    expect(html).toContain('<header class="ax-title ax-slide" data-slide="0">');
    expect(html).toContain('<h1 data-path="/title">A &lt;b&gt;title&lt;/b&gt;</h1>');
    expect(html).toContain('<p class="ax-subtitle" data-path="/subtitle">A <em>subtitle</em></p>');
    expect(html).toContain('data-path="/meta/author"');
    expect(html).toContain('data-path="/meta/date"');
    expect(html).toContain('data-path="/meta/source"');
    expect(html).toContain('Ada');
    expect(html).not.toContain('<b>');
  });

  it('escapes text even when it looks like a closing script tag', () => {
    const html = renderBody({ v: 1, title: '</script><script>alert(1)</script>', sections: [] });

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('</script>');
    expect(html).toContain('&lt;/script&gt;');
  });
});

describe('renderBody layouts', () => {
  it('never auto-selects grid and groups consecutive stats', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'stat', label: 'One', value: 1 },
          { t: 'stat', label: 'Two', value: 2 },
          { t: 'stat', label: 'Three', value: 3 },
        ]),
      ),
    );

    expect(html).toContain('class="ax-section ax-slide ax-l-stack"');
    expect(html).not.toContain('ax-l-auto');
    expect(html.match(/class="ax-stats"/g)).toHaveLength(1);
    expect(html.match(/class="ax-stat"/g)).toHaveLength(3);
  });

  it('wraps separate runs of stats in their own containers', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'stat', label: 'One', value: 1 },
          { t: 'p', text: 'Break' },
          { t: 'stat', label: 'Two', value: 2 },
        ]),
      ),
    );

    expect(html.match(/class="ax-stats"/g)).toHaveLength(2);
  });

  it('auto-selects split for text plus one chart, image, or diagram', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'p', text: 'Some text' },
          { t: 'img', src: 'https://example.org/pic.png', alt: 'Pic' },
        ]),
      ),
    );

    expect(html).toContain('class="ax-section ax-slide ax-l-split"');
    expect(html).toContain('<div class="ax-split-text">');
    expect(html).toContain('<div class="ax-split-visual">');
  });

  it('does not split when a table is present', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'p', text: 'Some text' },
          { t: 'img', src: 'https://example.org/pic.png', alt: 'Pic' },
          { t: 'table', id: 't1', cols: ['a'], rows: [[1]] },
        ]),
      ),
    );

    expect(html).toContain('class="ax-section ax-slide ax-l-stack"');
  });

  it('auto-selects stack otherwise', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'p', text: 'Some text' },
          { t: 'table', id: 't1', cols: ['a'], rows: [[1]] },
          { t: 'table', id: 't2', cols: ['a'], rows: [[2]] },
        ]),
      ),
    );

    expect(html).toContain('class="ax-section ax-slide ax-l-stack"');
  });

  it('keeps an explicit layout', () => {
    const html = renderBody(docWith(section([{ t: 'p', text: 'x' }], 'hero')));

    expect(html).toContain('class="ax-section ax-slide ax-l-hero"');
  });
});

describe('renderBody paths and content', () => {
  it('adds JSON pointer data paths to headings, blocks, list items, and cells', () => {
    const html = renderBody(
      docWith(
        section(
          [
            { t: 'p', text: 'Paragraph' },
            { t: 'list', items: ['One', 'Two'] },
            {
              t: 'table',
              id: 't1',
              cols: ['Name', 'Value'],
              rows: [
                ['A', 1],
                ['B', 2],
              ],
            },
          ],
          'stack',
        ),
      ),
    );

    expect(html).toContain('data-path="/sections/0/heading"');
    expect(html).toContain('data-path="/sections/0/blocks/0/text"');
    expect(html).toContain('data-path="/sections/0/blocks/1/items/0"');
    expect(html).toContain('data-path="/sections/0/blocks/1/items/1"');
    expect(html).toContain('data-path="/sections/0/blocks/2/rows/0/0"');
    expect(html).toContain('data-path="/sections/0/blocks/2/rows/1/1"');
    expect(html).toContain('<td class="num" data-path="/sections/0/blocks/2/rows/0/1">1</td>');
  });

  it('renders section notes hidden', () => {
    const html = renderBody({
      v: 1,
      title: 'T',
      sections: [{ id: 's1', notes: 'Say this', blocks: [] }],
    });

    expect(html).toContain('<aside class="ax-notes" hidden>Say this</aside>');
  });

  it('joins Latin soft line breaks with spaces and removes CJK ones', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'p', text: 'hello\nworld' },
          { t: 'p', text: '你\n好' },
        ]),
      ),
    );

    expect(html).toContain('>hello world<');
    expect(html).toContain('>你好<');
  });

  it('resolves asset images and lazily loads https images', () => {
    const html = renderBody({
      v: 1,
      title: 'T',
      assets: { logo: 'data:image/png;base64,AAAA' },
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'img', src: 'asset:logo', alt: 'Logo' },
            { t: 'img', src: 'https://example.org/pic.png', alt: 'Pic' },
          ],
        },
      ],
    });

    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('src="https://example.org/pic.png"');
    expect(html).toContain('loading="lazy"');
  });

  it('drops unsafe image schemes and missing assets', () => {
    const html = renderBody({
      v: 1,
      title: 'T',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'img', src: 'javascript:alert(1)', alt: 'Bad' },
            { t: 'img', src: 'asset:missing', alt: 'Missing' },
          ],
        },
      ],
    });

    expect(html).not.toContain('<img');
    expect(html).not.toContain('javascript:');
  });

  it('renders each chart type from a table elsewhere in the document', () => {
    const table = {
      t: 'table' as const,
      id: 'data',
      cols: ['label', 'value'],
      rows: [
        ['A', 1],
        ['B', 2],
      ],
    };
    const types = ['line', 'area', 'bar', 'pie'] as const;

    for (const type of types) {
      const html = renderBody({
        v: 1,
        title: 'Charts',
        sections: [
          { id: 's1', blocks: [table] },
          {
            id: 's2',
            blocks: [{ t: 'chart', type, from: 'data', x: 'label', y: ['value'] }],
          },
        ],
      });

      expect(html).toContain('<figure class="ax-chart" data-path="/sections/1/blocks/0">');
      expect(html).toContain('<svg');
    }
  });

  it('resolves stats through the table and supports sign', () => {
    const html = renderBody({
      v: 1,
      title: 'Stats',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'table', id: 'data', cols: ['value'], rows: [[5], [9]] },
            { t: 'stat', label: 'Growth', from: 'data', col: 'value', calc: 'change', sign: true },
          ],
        },
      ],
    });

    expect(html).toContain('class="ax-stat-label ax-latin" data-path="/sections/0/blocks/1/label"');
    expect(html).toContain('class="ax-stat-value ax-stat-up">+4</span>');
  });

  it('falls back to a code block for an invalid diagram', () => {
    const html = renderBody(
      docWith(section([{ t: 'diagram', text: 'A --> <script>' }], 'stack')),
    );

    expect(html).toContain('<pre class="ax-code"><code>');
    expect(html).not.toContain('<script>');
  });
});

describe('renderBody nested lists', () => {
  it('renders one level of nested items with paths', () => {
    const html = renderBody(
      docWith(
        section([
          {
            t: 'list',
            items: ['Top', { text: 'Parent', items: ['Child one', 'Child two'] }],
          },
        ]),
      ),
    );

    expect(html).toContain('<li data-path="/sections/0/blocks/0/items/0">Top</li>');
    expect(html).toContain(
      '<span data-path="/sections/0/blocks/0/items/1/text">Parent</span>',
    );
    expect(html).toContain('<ul class="ax-sublist">');
    expect(html).toContain(
      '<li data-path="/sections/0/blocks/0/items/1/items/0">Child one</li>',
    );
    expect(html).toContain(
      '<li data-path="/sections/0/blocks/0/items/1/items/1">Child two</li>',
    );
  });

  it('uses ordered nested lists for ordered parents', () => {
    const html = renderBody(
      docWith(section([{ t: 'list', ordered: true, items: [{ text: 'Parent', items: ['Child'] }] }])),
    );

    expect(html).toContain('<ol>');
    expect(html).toContain('<ol class="ax-sublist">');
  });
});

describe('renderBody tables', () => {
  it('keeps temporal and chart x columns out of the numeric alignment', () => {
    const html = renderBody(
      docWith(
        section([
          {
            t: 'table',
            id: 't1',
            cols: ['Year', 'Code', 'Value'],
            rows: [
              [2019, 'A', 1],
              [2020, 'B', 2],
            ],
          },
          { t: 'chart', type: 'line', from: 't1', x: 'Code', y: ['Value'] },
        ]),
      ),
    );

    expect(html).toContain(
      '<th scope="col" data-path="/sections/0/blocks/0/cols/0">Year</th>',
    );
    expect(html).toContain(
      '<th scope="col" data-path="/sections/0/blocks/0/cols/1">Code</th>',
    );
    expect(html).toContain(
      '<td data-path="/sections/0/blocks/0/rows/0/0">2019</td>',
    );
    expect(html).toContain(
      '<th scope="col" class="num" data-path="/sections/0/blocks/0/cols/2">Value</th>',
    );
    expect(html).toContain(
      '<td class="num" data-path="/sections/0/blocks/0/rows/0/2">1</td>',
    );
  });

  it('marks a table as charted when a chart in the same section references it', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'table', id: 't1', cols: ['name', 'value'], rows: [['A', 1]] },
          { t: 'chart', type: 'bar', from: 't1', x: 'name', y: ['value'] },
        ]),
      ),
    );

    expect(html).toContain(
      '<div class="ax-table-wrap" data-charted data-table-path="/sections/0/blocks/0">',
    );
  });

  it('does not mark a table as charted when the chart is in another section', () => {
    const html = renderBody({
      v: 1,
      title: 'T',
      sections: [
        { id: 's1', blocks: [{ t: 'table', id: 't1', cols: ['name', 'value'], rows: [['A', 1]] }] },
        { id: 's2', blocks: [{ t: 'chart', type: 'bar', from: 't1', x: 'name', y: ['value'] }] },
      ],
    });

    expect(html).toContain(
      '<div class="ax-table-wrap" data-table-path="/sections/0/blocks/0">',
    );
    expect(html).not.toContain('data-charted');
  });

  it('does not mark a table as charted when no chart references it', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'table', id: 't1', cols: ['name', 'value'], rows: [['A', 1]] },
          { t: 'table', id: 't2', cols: ['name', 'value'], rows: [['B', 2]] },
          { t: 'chart', type: 'bar', from: 't2', x: 'name', y: ['value'] },
        ]),
      ),
    );

    expect(html).toContain(
      '<div class="ax-table-wrap" data-table-path="/sections/0/blocks/0">',
    );
    expect(html).toContain(
      '<div class="ax-table-wrap" data-charted data-table-path="/sections/0/blocks/1">',
    );
  });

  it('truncates long tables and adds a details toggle', () => {
    const rows = Array.from({ length: 14 }, (_value, index) => [`Row ${index + 1}`, index + 1]);
    const html = renderBody(
      docWith(
        section([
          {
            t: 'table',
            id: 't1',
            cols: ['name', 'value'],
            rows,
          },
        ]),
      ),
    );

    expect(html.match(/class="ax-rest"/g)).toHaveLength(6);
    expect(html).toContain(
      '<details class="ax-more"><summary>Show all 14 rows</summary></details>',
    );
    expect(html).toContain('data-path="/sections/0/blocks/0/rows/7/0"');
    expect(html).toContain('data-path="/sections/0/blocks/0/rows/8/0"');
  });

  it('adds a muted deck-only row count and marks compact chart tables', () => {
    const rows = Array.from({ length: 9 }, (_value, index) => [`Row ${index + 1}`, index + 1]);
    const html = renderBody({
      v: 1,
      title: 'T',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'chart', type: 'bar', from: 't1', x: 'name', y: ['value'] },
            { t: 'table', id: 't1', cols: ['name', 'value'], rows },
          ],
        },
      ],
    });

    expect(html).toContain('class="ax-section ax-slide ax-l-stack ax-has-chart-table"');
    expect(html).toContain('data-table-path="/sections/0/blocks/1"');
    expect(html).toContain('<p class="ax-deck-more">+ 5 more rows</p>');
  });

  it('counts hidden deck rows from the six-row limit', () => {
    const rows = Array.from({ length: 9 }, (_value, index) => [`Row ${index + 1}`, index + 1]);
    const html = renderBody(
      docWith(section([{ t: 'table', id: 't1', cols: ['name', 'value'], rows }])),
    );
    expect(html).toContain('<p class="ax-deck-more">+ 3 more rows</p>');
  });

  it('localizes the deck row count for Chinese documents', () => {
    const rows = Array.from({ length: 7 }, (_value, index) => [`行${index + 1}`, index + 1]);
    const html = renderBody({
      v: 1,
      title: 'T',
      lang: 'zh-CN',
      sections: [{ id: 's1', blocks: [{ t: 'table', id: 't1', cols: ['name', 'value'], rows }] }],
    });
    expect(html).toContain('<p class="ax-deck-more">还有 1 行</p>');
  });

  it('localizes the details toggle for Chinese documents', () => {
    const rows = Array.from({ length: 13 }, (_value, index) => [`行${index + 1}`, index + 1]);
    const html = renderBody({
      v: 1,
      title: 'T',
      lang: 'zh-CN',
      sections: [
        {
          id: 's1',
          blocks: [{ t: 'table', id: 't1', cols: ['name', 'value'], rows }],
        },
      ],
    });

    expect(html).toContain('<summary>展开全部 13 行</summary>');
  });
});

describe('renderBody callouts and images', () => {
  it('adds a tone label above callout text', () => {
    const html = renderBody(
      docWith(
        section(
          [
            { t: 'callout', text: 'Careful', tone: 'warn' },
            { t: 'callout', text: '注意', tone: 'tip' },
          ],
          'stack',
        ),
      ),
    );

    expect(html).toContain('<span class="ax-callout-label">Warning</span>');
    expect(html).toContain('<span class="ax-callout-label">Tip</span>');
  });

  it('localizes callout labels for Chinese documents', () => {
    const html = renderBody({
      v: 1,
      title: 'T',
      lang: 'zh-CN',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'callout', text: '一', tone: 'info' },
            { t: 'callout', text: '二', tone: 'tip' },
            { t: 'callout', text: '三', tone: 'warn' },
          ],
        },
      ],
    });

    expect(html).toContain('<span class="ax-callout-label">提示</span>');
    expect(html).toContain('<span class="ax-callout-label">建议</span>');
    expect(html).toContain('<span class="ax-callout-label">注意</span>');
  });

  it('omits images with unsupported sources entirely', () => {
    const html = renderBody({
      v: 1,
      title: 'T',
      sections: [
        {
          id: 's1',
          blocks: [{ t: 'img', src: 'pic.png', alt: 'Relative' }],
        },
      ],
    });

    expect(html).not.toContain('<figure');
    expect(html).not.toContain('<img');
  });
});

describe('renderBody deck lede', () => {
  it('moves a short headingless paragraph section onto the title slide', () => {
    const html = renderBody({
      v: 1,
      title: 'Title',
      subtitle: 'Subtitle',
      sections: [{ id: 's1', blocks: [{ t: 'p', text: 'Short intro.' }] }],
    });

    expect(html).toContain(
      '<p class="ax-lede" data-path="/sections/0/blocks/0/text">Short intro.</p>',
    );
    expect(html).not.toContain('class="ax-section ax-slide');
  });

  it('keeps the section as a slide when it has a heading', () => {
    const html = renderBody({
      v: 1,
      title: 'Title',
      sections: [{ id: 's1', heading: 'Intro', blocks: [{ t: 'p', text: 'Short intro.' }] }],
    });

    expect(html).not.toContain('class="ax-lede"');
    expect(html).toContain('class="ax-section ax-slide');
  });

  it('keeps the section as a slide when it has non-paragraph blocks', () => {
    const html = renderBody({
      v: 1,
      title: 'Title',
      sections: [
        { id: 's1', blocks: [{ t: 'p', text: 'Short intro.' }, { t: 'divider' }] },
      ],
    });

    expect(html).not.toContain('class="ax-lede"');
    expect(html).toContain('class="ax-section ax-slide');
  });

  it('keeps the section as a slide when the paragraphs reach 320 characters', () => {
    const html = renderBody({
      v: 1,
      title: 'Title',
      sections: [{ id: 's1', blocks: [{ t: 'p', text: 'a'.repeat(320) }] }],
    });

    expect(html).not.toContain('class="ax-lede"');
    expect(html).toContain('class="ax-section ax-slide');
  });

  it('renders multiple lede paragraphs with inline markdown', () => {
    const html = renderBody({
      v: 1,
      title: 'Title',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'p', text: 'First **intro**.' },
            { t: 'p', text: 'Second intro.' },
          ],
        },
      ],
    });

    expect(html.match(/class="ax-lede"/g)).toHaveLength(2);
    expect(html).toContain('First <strong>intro</strong>.');
  });
});

describe('renderBody line break whitespace', () => {
  it('collapses spaces around soft line breaks', () => {
    const html = renderBody(
      docWith(
        section([
          { t: 'p', text: 'a \nhello' },
          { t: 'p', text: 'hello\n ' },
        ]),
      ),
    );

    expect(html).toContain('>a  hello<');
    expect(html).toContain('>hello  </p>');
  });
});
