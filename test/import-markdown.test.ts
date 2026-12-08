import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importMarkdown } from '../src/import/markdown.js';
import { validate } from '../src/schema.js';
import type { Block, Section } from '../src/schema.js';

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

function blocks(section: Section | undefined): Block[] {
  return section?.blocks ?? [];
}

describe('importMarkdown', () => {
  it('imports a Chinese report with front matter, tables, alerts, flow, lists, and notes', () => {
    const doc = importMarkdown(fixture('report-zh.md'));
    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('季度运营报告');
    expect(doc.subtitle).toBe('2024 年业务概览');
    expect(doc.lang).toBe('zh-CN');
    expect(doc.theme).toBe('ink');
    expect(doc.meta).toEqual({ author: '数据团队', date: '2024-12-31' });

    const intro = doc.sections[0];
    expect(intro.heading).toBeUndefined();
    expect(blocks(intro)).toEqual([{ t: 'p', text: '本报告汇总了全年关键指标与趋势。' }]);

    const revenue = doc.sections[1];
    expect(revenue.heading).toBe('收入趋势');
    const table = blocks(revenue).find((block) => block.t === 'table');
    expect(table).toMatchObject({
      t: 'table',
      cols: ['年份', '收入', '增长率 (%)'],
      rows: [
        [2021, 1200, 4],
        [2022, 1500, 6],
        [2023, 1800, 8],
        [2024, 2100, 10],
      ],
    });
    const tableIndex = blocks(revenue).findIndex((block) => block === table);
    expect(blocks(revenue)[tableIndex - 1]).toEqual({
      t: 'chart',
      type: 'line',
      from: (table as { id: string }).id,
      x: '年份',
      y: ['收入'],
    });

    const callouts = blocks(revenue).filter((block) => block.t === 'callout');
    expect(callouts).toEqual([
      { t: 'callout', text: '所有金额单位均为万元。', tone: 'info' },
      { t: 'callout', text: '第四季度数据为初步估算。', tone: 'warn' },
    ]);

    const structure = doc.sections[2];
    expect(structure.heading).toBe('业务结构');
    expect(structure.notes).toBe('强调收入连续四年增长。');

    const list = blocks(structure).find((block) => block.t === 'list');
    expect(list).toEqual({
      t: 'list',
      items: [
        { text: '核心产品', items: ['订阅收入', '增值服务'] },
        { text: '新市场', items: ['东南亚', '中东'] },
      ],
    });

    const diagram = blocks(structure).find((block) => block.t === 'diagram');
    expect(diagram).toEqual({
      t: 'diagram',
      text: 'flow LR\nA[线索] --> B[转化]\nB --> C[留存]',
    });

    const image = blocks(structure).find((block) => block.t === 'img');
    expect(image).toEqual({
      t: 'img',
      src: 'https://example.test/trend.png',
      alt: '增长趋势',
    });
    expect(blocks(structure).some((block) => block.t === 'h' && block.text === '备注')).toBe(true);
  });

  it('imports an English article and adds a chart before a numeric table', () => {
    const doc = importMarkdown(fixture('article-en.md'));
    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('The Quiet Web');
    expect(doc.subtitle).toBe('A short essay about slow, durable software.');
    expect(doc.lang).toBe('en');
    expect(doc.meta).toBeUndefined();

    expect(doc.sections.map((section) => section.heading)).toEqual(['Why it matters', 'Growth']);
    expect(blocks(doc.sections[0])[0]).toEqual({
      t: 'p',
      text: 'Small tools respect attention. They load fast, stay readable, and keep working offline.',
    });
    expect(blocks(doc.sections[0])).toContainEqual({
      t: 'quote',
      text: 'Simple systems are easier to trust.',
    });

    const growth = blocks(doc.sections[1]);
    const tableIndex = growth.findIndex((block) => block.t === 'table');
    expect(growth[tableIndex]).toMatchObject({
      t: 'table',
      cols: ['Year', 'Readers', 'Revenue'],
      rows: [
        [2019, 120, 4500],
        [2020, 240, 6100],
        [2021, 480, 9300],
        [2022, 720, 12800],
      ],
    });
    expect(growth[tableIndex - 1]).toEqual({
      t: 'chart',
      type: 'line',
      from: (growth[tableIndex] as { id: string }).id,
      x: 'Year',
      y: ['Readers'],
    });
    expect(growth.some((block) => block.t === 'code' && block.lang === 'ts')).toBe(true);
  });

  it('uses filename and fallback titles without a heading', () => {
    const fromName = importMarkdown('Plain body text.', { name: 'notes.md' });
    expect(fromName.title).toBe('Plain body text.');

    const fromOption = importMarkdown('', { name: 'notes.md' });
    expect(fromOption.title).toBe('notes');
    expect(validate(fromOption)).toEqual([]);

    expect(importMarkdown('').title).toBe('Untitled');
  });

  it('converts inline HTML to text and keeps markdown source', () => {
    const doc = importMarkdown('# Title\n\n## Part\n\nHello <b>world</b> and **bold**.');
    const paragraph = blocks(doc.sections[0])[0];
    expect(paragraph).toEqual({ t: 'p', text: 'Hello world and **bold**.' });
  });

  it('uses bar charts for category first columns and keeps auto charts beside diagrams', () => {
    const doc = importMarkdown(
      '# T\n\n| Region | Sales |\n| --- | --- |\n| North | 10 |\n| South | 20 |\n| East | 30 |',
    );
    const section = doc.sections[0];
    const chart = blocks(section).find((block) => block.t === 'chart');
    expect(chart).toMatchObject({ type: 'bar', x: 'Region', y: ['Sales'] });

    const withFlow = importMarkdown('# T\n\n| A | B |\n| --- | --- |\n| x | 1 |\n| y | 2 |\n| z | 3 |\n\n```flow\ngraph TD\nA-->B\n```');
    const flowBlocks = blocks(withFlow.sections[0]);
    expect(flowBlocks.find((block) => block.t === 'chart')).toMatchObject({
      type: 'bar',
      x: 'A',
      y: ['B'],
    });
    expect(flowBlocks.some((block) => block.t === 'diagram')).toBe(true);
  });

  it('adds a percent unit to numeric columns parsed from percent values', () => {
    const doc = importMarkdown(
      '# T\n\n| Year | Rate | Share % |\n| --- | --- | --- |\n| 2021 | 4% | 10% |\n| 2022 | 6% | 20% |\n| 2023 | 8% | 30% |',
    );
    const table = blocks(doc.sections[0]).find((block) => block.t === 'table');
    expect(table).toMatchObject({ cols: ['Year', 'Rate (%)', 'Share %'] });
  });
});

describe('importMarkdown nested lists', () => {
  it('keeps one nested level and flattens deeper levels into it', () => {
    const doc = importMarkdown(
      [
        '# T',
        '',
        '- Parent',
        '  - Child',
        '    - Grandchild',
        '  - Sibling',
        '- Next',
      ].join('\n'),
    );
    const list = blocks(doc.sections[0]).find((block) => block.t === 'list');

    expect(list).toEqual({
      t: 'list',
      items: [
        { text: 'Parent', items: ['Child', 'Grandchild', 'Sibling'] },
        'Next',
      ],
    });
  });
});

describe('importMarkdown quotes and stats', () => {
  it('extracts a trailing citation from a blockquote', () => {
    const doc = importMarkdown('# T\n\n## S\n\n> Less is more\n> — Mies');

    expect(blocks(doc.sections[0])[0]).toEqual({
      t: 'quote',
      text: 'Less is more',
      cite: 'Mies',
    });
  });

  it('accepts alternate citation dashes and removes the line', () => {
    for (const dash of ['—', '--', '―']) {
      const doc = importMarkdown(`# T\n\n## S\n\n> Quote body\n> ${dash} Source`);
      expect(blocks(doc.sections[0])[0]).toEqual({
        t: 'quote',
        text: 'Quote body',
        cite: 'Source',
      });
    }
  });

  it('converts stat lists with literal values into consecutive stat blocks', () => {
    const doc = importMarkdown(
      [
        '# T',
        '',
        '## S',
        '',
        '- **Revenue:** +35.2%',
        '- **Users：** 1,234',
        '- **Growth**: 12.5k',
        '- **Margin**：3.5 亿',
        '- **Count:** 2x',
        '- **Delta:** -8.25',
        '- **Share:** 12 M',
      ].join('\n'),
    );

    expect(blocks(doc.sections[0])).toEqual([
      { t: 'stat', label: 'Revenue', value: '+35.2%' },
      { t: 'stat', label: 'Users', value: '1,234' },
      { t: 'stat', label: 'Growth', value: '12.5k' },
      { t: 'stat', label: 'Margin', value: '3.5 亿' },
      { t: 'stat', label: 'Count', value: '2x' },
      { t: 'stat', label: 'Delta', value: '-8.25' },
      { t: 'stat', label: 'Share', value: '12 M' },
    ]);
  });

  it('keeps lists that contain any non-matching item', () => {
    const doc = importMarkdown('# T\n\n## S\n\n- **Revenue:** +35.2%\n- Plain text');

    expect(blocks(doc.sections[0])).toEqual([
      { t: 'list', items: ['**Revenue:** +35.2%', 'Plain text'] },
    ]);
  });

  it('keeps nested stat-like lists as lists', () => {
    const doc = importMarkdown('# T\n\n## S\n\n- **Revenue:** +35.2%\n  - Nested');

    expect(blocks(doc.sections[0])[0].t).toBe('list');
  });
});

describe('importMarkdown computed stats', () => {
  const table = [
    '| Month | Rides |',
    '| --- | --- |',
    '| Jan | 10 |',
    '| Feb | 20 |',
    '| Mar | 30 |',
  ].join('\n');

  function statOf(markdown: string): Block | undefined {
    return importMarkdown(markdown)
      .sections.flatMap((section) => section.blocks)
      .find((block) => block.t === 'stat');
  }

  it('resolves a formula against the nearest preceding table in the section', () => {
    const doc = importMarkdown(`# T\n\n## S\n\n${table}\n\n- **Total:** =sum(Rides)`);

    expect(blocks(doc.sections[0]).find((block) => block.t === 'stat')).toEqual({
      t: 'stat',
      label: 'Total',
      from: 't1',
      col: 'Rides',
      calc: 'sum',
    });
  });

  it('keeps a unit written after the formula', () => {
    expect(statOf(`# T\n\n## S\n\n${table}\n\n- **Total:** =sum(Rides)万次`)).toMatchObject({
      calc: 'sum',
      unit: '万次',
    });
    expect(statOf(`# T\n\n## S\n\n${table}\n\n- **Total:** =SUM(rides) k`)).toMatchObject({
      calc: 'sum',
      col: 'Rides',
      unit: ' k',
    });
  });

  it('prefers a preceding table in the section over an earlier one', () => {
    const stat = statOf(
      [
        '# T',
        '',
        '| Region | Sales |',
        '| --- | --- |',
        '| N | 1 |',
        '| S | 2 |',
        '| E | 3 |',
        '',
        '## S',
        '',
        table,
        '',
        '- **Total:** =sum(Rides)',
      ].join('\n'),
    );

    expect(stat).toMatchObject({ t: 'stat', from: 't2', col: 'Rides', calc: 'sum' });
  });

  it('falls back to the nearest preceding table in the document', () => {
    const stat = statOf(
      ['# T', '', table, '', '## S', '', '- **Total:** =sum(Rides)'].join('\n'),
    );

    expect(stat).toMatchObject({ t: 'stat', from: 't1', col: 'Rides', calc: 'sum' });
  });

  it('uses the first following table in the section when nothing precedes', () => {
    const stat = statOf(
      ['# T', '', '## S', '', '- **Total:** =sum(Rides)', '', table].join('\n'),
    );

    expect(stat).toMatchObject({ t: 'stat', from: 't1', col: 'Rides', calc: 'sum' });
  });

  it('matches function names, case, whitespace, and the percent suffix loosely', () => {
    const doc = importMarkdown(
      [
        '# T',
        '',
        '| Year | Rate |',
        '| --- | --- |',
        '| 2021 | 4% |',
        '| 2022 | 6% |',
        '| 2023 | 8% |',
        '',
        '- **Average rate:** =MeAn(  rate  )',
      ].join('\n'),
    );

    expect(blocks(doc.sections[0]).find((block) => block.t === 'stat')).toEqual({
      t: 'stat',
      label: 'Average rate',
      from: 't1',
      col: 'Rate (%)',
      calc: 'mean',
    });
  });

  it('keeps a list plain when the function is unknown', () => {
    const doc = importMarkdown(`# T\n\n## S\n\n${table}\n\n- **Total:** =bogus(Rides)`);

    expect(blocks(doc.sections[0]).some((block) => block.t === 'stat')).toBe(false);
    expect(blocks(doc.sections[0]).find((block) => block.t === 'list')).toEqual({
      t: 'list',
      items: ['**Total:** =bogus(Rides)'],
    });
  });

  it('keeps a list plain when the column is missing', () => {
    const doc = importMarkdown(`# T\n\n## S\n\n${table}\n\n- **Total:** =sum(Nope)`);

    expect(blocks(doc.sections[0]).some((block) => block.t === 'stat')).toBe(false);
    expect(blocks(doc.sections[0]).find((block) => block.t === 'list')).toEqual({
      t: 'list',
      items: ['**Total:** =sum(Nope)'],
    });
  });

  it('keeps a mixed list plain', () => {
    const doc = importMarkdown(
      `# T\n\n## S\n\n${table}\n\n- **Total:** =sum(Rides)\n- Plain text`,
    );

    expect(blocks(doc.sections[0])).toContainEqual({
      t: 'list',
      items: ['**Total:** =sum(Rides)', 'Plain text'],
    });
  });
});
