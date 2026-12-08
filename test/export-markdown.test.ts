import { describe, expect, it } from 'vitest';
import { docToMarkdown } from '../src/export/markdown.js';
import { importMarkdown } from '../src/import/markdown.js';
import type { Doc } from '../src/schema.js';

function sampleDoc(): Doc {
  return {
    v: 1,
    title: 'Quarterly Report',
    subtitle: 'A *brief* overview',
    lang: 'en',
    theme: 'ink',
    meta: { author: 'Team', date: '2026-01-02' },
    sections: [
      {
        id: 's1',
        heading: 'Intro',
        blocks: [
          { t: 'p', text: 'Hello **world** and `code`.' },
          { t: 'list', items: ['One', 'Two'] },
          {
            t: 'list',
            ordered: true,
            items: ['First', { text: 'Second', items: ['Nested A', 'Nested B'] }],
          },
        ],
      },
      {
        id: 's2',
        heading: 'Data',
        blocks: [
          {
            t: 'table',
            id: 't1',
            cols: ['Month', 'Sales', 'Profit'],
            rows: [
              ['Jan', 10, 2],
              ['Feb', 20, 5],
            ],
          },
          { t: 'callout', text: 'Mind the gap', tone: 'warn' },
          { t: 'quote', text: 'Less is more', cite: 'Mies' },
          { t: 'code', text: 'const x = 1;', lang: 'ts' },
          { t: 'divider' },
          { t: 'h', text: 'Detail', level: 4 },
          { t: 'stat', label: 'Total', value: 30 },
          { t: 'stat', label: 'Mean', value: 15 },
        ],
      },
    ],
  };
}

describe('docToMarkdown front matter and sections', () => {
  it('writes front matter fields only when set', () => {
    const markdown = docToMarkdown(sampleDoc());

    expect(markdown.startsWith('---\ntitle: Quarterly Report\n')).toBe(true);
    expect(markdown).toContain('subtitle: A *brief* overview');
    expect(markdown).toContain('lang: en');
    expect(markdown).toContain('theme: ink');
    expect(markdown).toContain('author: Team');
    expect(markdown).toContain('date: 2026-01-02');
    expect(markdown).toContain('\n---\n\n## Intro');

    const minimal = docToMarkdown({ v: 1, title: 'Only', sections: [] });
    expect(minimal).toBe('---\ntitle: Only\n---\n');
  });

  it('renders headings, paragraphs, lists, quotes, callouts, code, and dividers', () => {
    const markdown = docToMarkdown(sampleDoc());

    expect(markdown).toContain('## Intro');
    expect(markdown).toContain('### Detail');
    expect(markdown).toContain('Hello **world** and `code`.');
    expect(markdown).toContain('- One\n- Two');
    expect(markdown).toContain('1. First\n2. Second\n   1. Nested A\n   2. Nested B');
    expect(markdown).toContain('> Less is more\n> — Mies');
    expect(markdown).toContain('> [!WARNING]\n> Mind the gap');
    expect(markdown).toContain('```ts\nconst x = 1;\n```');
    expect(markdown).toContain('\n---\n');
  });

  it('groups consecutive stats into one list', () => {
    const markdown = docToMarkdown(sampleDoc());

    expect(markdown).toContain('- **Total:** 30\n- **Mean:** 15');
  });

  it('omits charts, resolves asset images, and keeps notes as comments', () => {
    const doc: Doc = {
      v: 1,
      title: 'Assets',
      assets: { logo: 'data:image/png;base64,AAAA' },
      sections: [
        {
          id: 's1',
          notes: 'Say hello',
          blocks: [
            {
              t: 'chart',
              type: 'line',
              from: 't1',
              x: 'x',
              y: ['y'],
            },
            { t: 'table', id: 't1', cols: ['x', 'y'], rows: [['a', 1]] },
            { t: 'img', src: 'asset:logo', alt: 'Logo', caption: 'The logo' },
            { t: 'img', src: 'https://example.org/a.png' },
          ],
        },
      ],
    };
    const markdown = docToMarkdown(doc);

    expect(markdown).not.toContain('chart');
    expect(markdown).toContain('![Logo](assets/logo "The logo")');
    expect(markdown).toContain('![](https://example.org/a.png)');
    expect(markdown).toContain('<!-- notes: Say hello -->');
  });

  it('escapes pipes and leaves cells empty for nulls', () => {
    const doc: Doc = {
      v: 1,
      title: 'Pipes',
      sections: [
        {
          id: 's1',
          blocks: [{ t: 'table', id: 't1', cols: ['A', 'B'], rows: [['x|y', null]] }],
        },
      ],
    };

    expect(docToMarkdown(doc)).toContain('| x\\|y |  |');
  });

  it('quotes front matter values that need it', () => {
    expect(docToMarkdown({ v: 1, title: 'Plain', sections: [] })).toContain('title: Plain');
    expect(docToMarkdown({ v: 1, title: 'A: B', sections: [] })).toContain('title: "A: B"');
    expect(docToMarkdown({ v: 1, title: 'Say "hi"', sections: [] })).toContain(`title: 'Say "hi"'`);
    expect(docToMarkdown({ v: 1, title: `Both "d" and 's'`, sections: [] })).toContain(
      `title: "Both 'd' and 's'"`,
    );
    expect(docToMarkdown({ v: 1, title: ' \n ', sections: [] })).toContain('title: ""');
  });

  it('renders blocks without optional fields and skips empty sections', () => {
    const doc: Doc = {
      v: 1,
      title: 'Edge',
      subtitle: ' \n ',
      sections: [
        { id: 's1', blocks: [] },
        {
          id: 's2',
          blocks: [
            { t: 'h', text: 'Sub' },
            { t: 'callout', text: 'First\n\nSecond' },
            { t: 'code', text: 'print(1)' },
            { t: 'diagram', text: 'flow LR\nA --> B' },
            { t: 'quote', text: 'Line one\n\nLine two', cite: '' },
            { t: 'list', items: ['One', { text: 'Two', items: ['Nested'] }] },
          ],
        },
      ],
    };

    const markdown = docToMarkdown(doc);
    expect(markdown).toContain('subtitle: ""');
    expect(markdown).toContain('### Sub');
    expect(markdown).toContain('> [!NOTE]\n> First\n>\n> Second');
    expect(markdown).toContain('```\nprint(1)\n```');
    expect(markdown).toContain('```flow\nflow LR\nA --> B\n```');
    expect(markdown).toContain('> Line one\n>\n> Line two');
    expect(markdown).toContain('- One\n- Two\n  - Nested');
  });
});

describe('markdown export round trip', () => {
  it('round-trips quotes with citations and stat lists', () => {
    const original: Doc = {
      v: 1,
      title: 'Round trip',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'quote', text: 'Less is more', cite: 'Mies' },
            { t: 'stat', label: 'Revenue', value: '+35.2%' },
            { t: 'stat', label: 'Users', value: '1,234' },
          ],
        },
      ],
    };

    const markdown = docToMarkdown(original);
    expect(markdown).toContain('> Less is more\n> — Mies');
    expect(markdown).toContain('- **Revenue:** +35.2%\n- **Users:** 1,234');

    const round = importMarkdown(markdown);
    expect(round.sections[0].blocks).toEqual(original.sections[0].blocks);
  });

  it('writes computed stats as formulas and keeps literals literal', () => {
    const original: Doc = {
      v: 1,
      title: 'Computed',
      sections: [
        {
          id: 's1',
          blocks: [
            {
              t: 'table',
              id: 't1',
              cols: ['Month', 'Rides'],
              rows: [
                ['Jan', 10],
                ['Feb', 20],
                ['Mar', 30],
              ],
            },
            { t: 'stat', label: 'Total', from: 't1', col: 'Rides', calc: 'sum' },
            { t: 'stat', label: 'Team', value: 4 },
            { t: 'stat', label: 'Peak', from: 't1', col: 'Rides', calc: 'max', unit: ' k' },
          ],
        },
      ],
    };

    const markdown = docToMarkdown(original);
    expect(markdown).toContain('- **Total:** =sum(Rides)\n- **Team:** 4\n- **Peak:** =max(Rides) k');

    const round = importMarkdown(markdown);
    expect(round.sections[0].blocks.find((block) => block.t === 'table')).toMatchObject({
      id: 't1',
      cols: ['Month', 'Rides'],
    });
    expect(round.sections[0].blocks.filter((block) => block.t === 'stat')).toEqual([
      { t: 'stat', label: 'Total', from: 't1', col: 'Rides', calc: 'sum' },
      { t: 'stat', label: 'Team', value: '4' },
      { t: 'stat', label: 'Peak', from: 't1', col: 'Rides', calc: 'max', unit: ' k' },
    ]);
  });

  it('preserves title, headings, paragraphs, lists, and tables', () => {
    const original = sampleDoc();
    const markdown = docToMarkdown(original);
    const round = importMarkdown(markdown);

    expect(round.title).toBe(original.title);
    expect(round.subtitle).toBe(original.subtitle);
    expect(round.lang).toBe(original.lang);
    expect(round.theme).toBe(original.theme);
    expect(round.meta).toMatchObject({ author: 'Team', date: '2026-01-02' });

    expect(round.sections.map((section) => section.heading)).toEqual(
      original.sections.map((section) => section.heading),
    );

    const paragraphs = round.sections.flatMap((section) =>
      section.blocks.filter((block) => block.t === 'p').map((block) => block.text),
    );
    expect(paragraphs).toContain('Hello **world** and `code`.');

    const lists = round.sections.flatMap((section) =>
      section.blocks.filter((block) => block.t === 'list'),
    );
    expect(lists[0].items).toEqual(['One', 'Two']);
    expect(lists[1].ordered).toBe(true);
    expect(lists[1].items[0]).toBe('First');
    expect(lists[1].items[1]).toEqual({ text: 'Second', items: ['Nested A', 'Nested B'] });

    const tables = round.sections.flatMap((section) =>
      section.blocks.filter((block) => block.t === 'table'),
    );
    expect(tables[0].cols).toEqual(['Month', 'Sales', 'Profit']);
    expect(tables[0].rows).toEqual([
      ['Jan', 10, 2],
      ['Feb', 20, 5],
    ]);
  });

  it('neutralises every comment terminator in speaker notes', () => {
    const doc: Doc = {
      v: 1,
      title: 'Notes',
      sections: [{ id: 's1', heading: 'A', notes: 'one --> two --!> three', blocks: [{ t: 'p', text: 'x' }] }],
    };
    const markdown = docToMarkdown(doc);
    expect(markdown).toContain('<!-- notes: one -- > two -- > three -->');
  });
});
