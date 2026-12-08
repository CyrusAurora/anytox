import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importCsv, parseCsv } from '../src/import/csv.js';
import { validate } from '../src/schema.js';

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('parseCsv', () => {
  it('parses quoted fields, escaped quotes, embedded newlines, and CRLF', () => {
    const rows = parseCsv('\uFEFFa,b\r\n"x, y","he said ""hi""\r\nnext",3\r\n');
    expect(rows).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"\r\nnext', '3'],
    ]);
  });

  it('auto-detects tabs and semicolons from the first line', () => {
    expect(parseCsv('a\tb\tc\n1\t2\t3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('preserves empty fields and trailing empty rows only when present', () => {
    expect(parseCsv('a,b\n1,\n')).toEqual([
      ['a', 'b'],
      ['1', ''],
    ]);
    expect(parseCsv('')).toEqual([]);
  });
});

describe('importCsv', () => {
  it('imports yearly values with stats, chart, and table', () => {
    const doc = importCsv(fixture('yearly.csv'), { name: 'yearly.csv' });
    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('Yearly');
    expect(doc.lang).toBe('en');
    expect(doc.sections).toHaveLength(1);
    expect(doc.sections[0].heading).toBe('Overview');

    const blocks = doc.sections[0].blocks;
    const stats = blocks.filter((block) => block.t === 'stat');
    expect(stats).toEqual([
      { t: 'stat', label: 'Latest revenue', from: 't1', col: 'revenue', calc: 'last' },
      {
        t: 'stat',
        label: 'Change since 2015',
        from: 't1',
        col: 'revenue',
        calc: 'change',
        sign: true,
      },
      {
        t: 'stat',
        label: '% change since 2015',
        from: 't1',
        col: 'revenue',
        calc: 'pct_change',
        unit: '%',
        sign: true,
      },
      { t: 'stat', label: '2015 revenue', from: 't1', col: 'revenue', calc: 'first' },
    ]);

    const chart = blocks.find((block) => block.t === 'chart');
    expect(chart).toEqual({ t: 'chart', type: 'line', from: 't1', x: 'year', y: ['revenue'] });

    const table = blocks[blocks.length - 1];
    expect(table).toMatchObject({ t: 'table', cols: ['year', 'revenue'] });
    if (table.t === 'table') {
      expect(table.rows).toHaveLength(10);
      expect(table.rows[0]).toEqual([2015, 120]);
      expect(table.rows[9]).toEqual([2024, 910]);
    }
  });

  it('picks the first numeric non-temporal column as the main column', () => {
    const doc = importCsv(
      [
        'Year,Mean,Uncertainty',
        '2019,400,0.10',
        '2020,410,0.12',
        '2021,420,0.09',
        '2022,430,0.11',
      ].join('\n'),
    );
    expect(validate(doc)).toEqual([]);

    const blocks = doc.sections[0].blocks;
    const stats = blocks.filter((block) => block.t === 'stat');
    expect(stats.map((stat) => stat.t === 'stat' && stat.col)).toEqual([
      'Mean',
      'Mean',
      'Mean',
      'Mean',
    ]);
    expect(stats[1]).toMatchObject({ label: 'Change since 2019', calc: 'change', sign: true });
    expect(stats[2]).toMatchObject({ label: '% change since 2019', calc: 'pct_change', sign: true });

    const chart = blocks.find((block) => block.t === 'chart');
    expect(chart).toEqual({ t: 'chart', type: 'line', from: 't1', x: 'Year', y: ['Mean'] });
  });

  it('detects Chinese headers and uses Chinese stat labels', () => {
    const doc = importCsv(['年份,收入', '2021,100', '2022,150', '2023,180'].join('\n'));
    expect(validate(doc)).toEqual([]);
    expect(doc.lang).toBe('zh-CN');

    const stats = doc.sections[0].blocks.filter((block) => block.t === 'stat');
    expect(stats).toEqual([
      { t: 'stat', label: '最新收入', from: 't1', col: '收入', calc: 'last' },
      { t: 'stat', label: '较2021变化', from: 't1', col: '收入', calc: 'change', sign: true },
      {
        t: 'stat',
        label: '较2021变化率',
        from: 't1',
        col: '收入',
        calc: 'pct_change',
        unit: '%',
        sign: true,
      },
      { t: 'stat', label: '2021 年收入', from: 't1', col: '收入', calc: 'first' },
    ]);
  });

  it('uses generic change labels when there is no x column', () => {
    const doc = importCsv(['value', '10', '12', '15'].join('\n'));
    const stats = doc.sections[0].blocks.filter((block) => block.t === 'stat');
    expect(stats.map((stat) => stat.t === 'stat' && stat.label)).toEqual([
      'Latest value',
      'Change',
      '% change',
      'First value',
    ]);
  });

  it('keeps Peak when the maximum is not the last value', () => {
    const doc = importCsv(['year,value', '2020,10', '2021,30', '2022,20'].join('\n'));
    const stats = doc.sections[0].blocks.filter((block) => block.t === 'stat');
    expect(stats[3]).toEqual({
      t: 'stat',
      label: 'Peak value',
      from: 't1',
      col: 'value',
      calc: 'max',
    });
  });

  it('labels the first value for non-year x values', () => {
    const zh = importCsv(['季度,收入', 'Q1,10', 'Q2,20', 'Q3,30'].join('\n'));
    const zhStats = zh.sections[0].blocks.filter((block) => block.t === 'stat');
    expect(zhStats[3]).toMatchObject({ label: 'Q1收入', calc: 'first' });

    const en = importCsv(['category,value', 'A,10', 'B,20', 'C,30'].join('\n'));
    const enStats = en.sections[0].blocks.filter((block) => block.t === 'stat');
    expect(enStats[3]).toMatchObject({ label: 'A value', calc: 'first' });
  });

  it('imports TSV data and derives a title from the filename', () => {
    const doc = importCsv(fixture('data.tsv'), { name: 'data.tsv' });
    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('Data');
    const table = doc.sections[0].blocks.find((block) => block.t === 'table');
    expect(table).toMatchObject({
      t: 'table',
      cols: ['name', 'value', 'note'],
      rows: [
        ['alpha', 12, 'first'],
        ['beta', 18, 'second'],
        ['gamma', 27, 'third'],
      ],
    });
    const chart = doc.sections[0].blocks.find((block) => block.t === 'chart');
    expect(chart).toMatchObject({ type: 'bar', x: 'name', y: ['value'] });
  });

  it('imports quoted comma data and skips leading comments', () => {
    const doc = importCsv(fixture('quoted.csv'), { name: 'quoted.csv' });
    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('Quoted');
    const table = doc.sections[0].blocks.find((block) => block.t === 'table');
    expect(table).toMatchObject({
      t: 'table',
      cols: ['name', 'note', 'amount'],
      rows: [
        ['Alpha, one', 'He said "hello"', 1200],
        ['Beta two', 'line one\nline two', 900],
      ],
    });
  });

  it('falls back to the Data title and tolerates missing data', () => {
    const doc = importCsv('# only a comment\n');
    expect(doc.title).toBe('Data');
    expect(validate(doc)).toEqual([]);
    expect(doc.sections[0].heading).toBe('Overview');
  });

  it('uses a line chart when a category table has more than 30 rows', () => {
    const rows = ['label,value', ...Array.from({ length: 31 }, (_value, index) => `row${index},${index}`)];
    const doc = importCsv(rows.join('\n'));
    const chart = doc.sections[0].blocks.find((block) => block.t === 'chart');
    expect(chart).toMatchObject({ type: 'line', x: 'label', y: ['value'] });
  });
});

describe('importCsv chart placement', () => {
  it('orders blocks as stats, chart, then table', () => {
    const doc = importCsv(['year,value', '2020,1', '2021,2', '2022,3'].join('\n'));

    expect(doc.sections[0].blocks.map((block) => block.t)).toEqual([
      'stat',
      'stat',
      'stat',
      'stat',
      'chart',
      'table',
    ]);
  });
});

describe('importCsv edge cases', () => {
  it('detects delimiters when the first line uses quoted fields and escaped quotes', () => {
    expect(parseCsv('"a""b,c",d\n1,2')).toEqual([
      ['a"b,c', 'd'],
      ['1', '2'],
    ]);
  });

  it('falls back to the Data title when the filename has no base name', () => {
    const doc = importCsv('a,b\n1,2', { name: '.csv' });
    expect(doc.title).toBe('Data');
  });

  it('keeps empty numeric cells as null and trims ragged rows', () => {
    const doc = importCsv(['year,value,other', '2020,,x', '2021,5,'].join('\n'));
    const table = doc.sections[0].blocks.find((block) => block.t === 'table');
    expect(table).toMatchObject({
      t: 'table',
      rows: [
        [2020, null, 'x'],
        [2021, 5, null],
      ],
    });
    const chart = doc.sections[0].blocks.find((block) => block.t === 'chart');
    expect(chart).toMatchObject({ type: 'line', x: 'year', y: ['value'] });
  });

  it('treats a numeric first column with blanks as non-temporal', () => {
    const doc = importCsv(['first,value', ',10', '2,20', '3,30'].join('\n'));
    const chart = doc.sections[0].blocks.find((block) => block.t === 'chart');
    expect(chart).toMatchObject({ type: 'bar', x: 'first', y: ['value'] });
  });

  it('compares all-zero columns with a zero scale', () => {
    const doc = importCsv(['name,a,b', 'x,0,0', 'y,0,0'].join('\n'));
    const chart = doc.sections[0].blocks.find((block) => block.t === 'chart');
    expect(chart).toMatchObject({ type: 'bar', x: 'name', y: ['a', 'b'] });
  });

  it('ignores non-finite values when measuring column scale', () => {
    const doc = importCsv(['name,value', 'a,1e999', 'b,2'].join('\n'));
    const chart = doc.sections[0].blocks.find((block) => block.t === 'chart');
    expect(chart).toMatchObject({ type: 'bar', x: 'name', y: ['value'] });
  });

  it('labels a Chinese first value without an x column', () => {
    const doc = importCsv(['收入', '10', '20', '30'].join('\n'));
    expect(doc.lang).toBe('zh-CN');
    const stats = doc.sections[0].blocks.filter((block) => block.t === 'stat');
    expect(stats.map((stat) => stat.t === 'stat' && stat.label)).toEqual([
      '最新收入',
      '变化',
      '变化率',
      '最早收入',
    ]);
  });

  it('keeps the Chinese peak label when the maximum is not last', () => {
    const doc = importCsv(['年份,收入', '2021,100', '2022,300', '2023,200'].join('\n'));
    const stats = doc.sections[0].blocks.filter((block) => block.t === 'stat');
    expect(stats[3]).toMatchObject({ label: '最高收入', calc: 'max' });
  });

  it('returns no stats when only meta columns are numeric', () => {
    const doc = importCsv(['year,id', '2020,1', '2021,2'].join('\n'));
    const stats = doc.sections[0].blocks.filter((block) => block.t === 'stat');
    expect(stats).toEqual([]);
  });
});
