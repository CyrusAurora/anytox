import { describe, expect, it } from 'vitest';
import { renderBody } from '../src/render/blocks.js';
import type { Doc } from '../src/schema.js';

describe('renderBody branch coverage', () => {
  it('renders editable documents with every block variant and optional attribute', () => {
    const doc: Doc = {
      v: 1,
      title: 'Branch coverage',
      subtitle: '',
      lang: 'zh-CN',
      meta: { author: '', date: '2026', source: 'source' },
      assets: {
        logo: 'data:image/png;base64,AA',
        remote: 'https://example.org/pic.png',
        local: 'relative.png',
        bad: 7 as unknown as string,
      },
      sections: [
        {
          id: 's1',
          heading: '',
          notes: 'Speaker notes',
          blocks: [
            { t: 'p', text: 'Paragraph', id: 'p-id' },
            { t: 'h', text: 'Default heading' },
            { t: 'h', text: 'Fourth heading', level: 4 },
            { t: 'list', ordered: false, id: 'list-id', items: ['One', { text: 'Two', items: [] }] },
            { t: 'quote', text: 'No cite', id: 'quote-id' },
            { t: 'quote', text: 'With cite', cite: 'Source' },
            { t: 'callout', text: 'Default tone' },
            { t: 'callout', text: 'Invalid tone', tone: 'invalid' as unknown as 'info' },
            { t: 'code', text: '<tag>', id: 'code-id' },
            { t: 'code', text: 'const value = 1;', lang: 'ts' },
            { t: 'img', src: 'asset:logo', id: 'img-id' },
            { t: 'img', src: 'asset:remote', alt: 'Remote', caption: 'Caption' },
            { t: 'img', src: 'asset:local' },
            { t: 'img', src: 'asset:missing' },
            { t: 'img', src: 'asset:bad' },
            { t: 'img', src: 'data:image/png;base64,BB' },
            {
              t: 'table',
              id: '',
              cols: ['日期', 'Value', 'Optional'],
              caption: 'Caption',
              rows: [
                [null, '', 1],
                ['2026', 2, null],
              ],
            },
            { t: 'stat', label: 'Text value', value: 'n/a' },
            { t: 'stat', label: '负数', value: -2, sign: true, id: 'stat-id' },
            { t: 'stat', label: 'Zero', value: 0, sign: true },
            { t: 'stat', label: 'Missing' },
            { t: 'chart', type: 'line', from: 'missing', x: 'x', y: ['y'] },
            { t: 'diagram', text: 'A --> B' },
            { t: 'divider', id: 'divider-id' },
          ],
        },
        {
          id: 's2',
          layout: 'split',
          blocks: [{ t: 'p', text: 'Text without a visual' }],
        },
      ],
    };

    const html = renderBody(doc, { editable: true });

    expect(html.startsWith('<article class="ax-doc ax-editing">')).toBe(true);
    expect(html).toContain('contenteditable="true"');
    expect(html).toContain('data-path="/meta/date"');
    expect(html).toContain('data-path="/meta/source"');
    expect(html).not.toContain('data-path="/meta/author"');
    expect(html).toContain('<h3 data-path="/sections/0/blocks/1/text"');
    expect(html).toContain('<h4 data-path="/sections/0/blocks/2/text"');
    expect(html).toContain('<ul id="list-id">');
    expect(html).toContain('<blockquote id="quote-id">');
    expect(html).toContain('<footer class="ax-cite" data-path="/sections/0/blocks/5/cite"');
    expect(html).toContain('data-tone="info"');
    expect(html).toContain('data-tone="invalid"');
    expect(html).toContain('<code class="language-ts"');
    expect(html).toContain('<figure class="ax-img" id="img-id">');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('<figcaption data-path="/sections/0/blocks/11/caption"');
    expect(html).toContain('data-path="/sections/0/blocks/16/caption"');
    expect(html).toContain('data-path="/sections/0/blocks/16/rows/0/0"');
    expect(html).toContain('data-path="/sections/0/blocks/16/rows/0/1"');
    expect(html).toContain('data-path="/sections/0/blocks/16/cols/0"');
    expect(html).toContain('ax-stat-value ax-stat-down');
    expect(html).toContain('class="ax-stat-label"');
    expect(html).toContain('<hr id="divider-id">');
    expect(html).toContain('<div class="ax-split-text">');
    expect(html).not.toContain('<div class="ax-split-visual">');
    expect(html).not.toContain('data-tone="invalid"><span class="ax-callout-label">invalid');
  });
});
