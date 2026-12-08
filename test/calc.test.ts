import { describe, expect, it } from 'vitest';
import { formatNumber, numericColumn, resolveStat, runCalc } from '../src/calc.js';
import type { CalcName, Doc, StatBlock, TableBlock } from '../src/schema.js';

const table: TableBlock = {
  t: 'table',
  id: 't1',
  cols: ['n', 'mixed', 'empty'],
  rows: [
    [1, '2', null],
    [2, 'x', null],
    [3, 4, null],
  ],
};

function docWith(blocks: Doc['sections'][number]['blocks']): Doc {
  return {
    v: 1,
    title: 'Calc',
    lang: 'en-US',
    sections: [{ id: 's1', blocks }],
  };
}

const stat = (value: Omit<StatBlock, 't' | 'label'>): StatBlock => ({ t: 'stat', label: 'S', ...value });

describe('numericColumn', () => {
  it('returns numbers in a column and skips non-numbers', () => {
    expect(numericColumn(table, 'n')).toEqual([1, 2, 3]);
    expect(numericColumn(table, 'mixed')).toEqual([4]);
    expect(numericColumn(table, 'empty')).toEqual([]);
  });

  it('returns an empty array for unknown columns', () => {
    expect(numericColumn(table, 'nope')).toEqual([]);
  });
});

describe('runCalc', () => {
  const values = [1, 2, 3, 4, 10];

  it('handles each aggregate', () => {
    expect(runCalc('first', values)).toBe(1);
    expect(runCalc('last', values)).toBe(10);
    expect(runCalc('min', values)).toBe(1);
    expect(runCalc('max', values)).toBe(10);
    expect(runCalc('sum', values)).toBe(20);
    expect(runCalc('mean', values)).toBe(4);
    expect(runCalc('median', values)).toBe(3);
    expect(runCalc('count', values)).toBe(5);
  });

  it('handles change metrics', () => {
    expect(runCalc('change', values)).toBe(9);
    expect(runCalc('pct_change', values)).toBe(900);
    expect(runCalc('mean_diff', [1, 3, 6])).toBe(2.5);
  });

  it('finds extrema that are not the first value', () => {
    expect(runCalc('min', [5, 3, 1])).toBe(1);
    expect(runCalc('max', [1, 3, 5])).toBe(5);
  });

  it('returns null for unknown calc names', () => {
    expect(runCalc('bogus' as CalcName, [1, 2])).toBeNull();
  });

  it('uses the absolute first value for percent change', () => {
    expect(runCalc('pct_change', [-10, -5])).toBe(50);
  });

  it('returns null for undefined changes', () => {
    expect(runCalc('pct_change', [0, 5])).toBeNull();
    expect(runCalc('mean_diff', [5])).toBeNull();
  });

  it('returns null for an unknown calc name', () => {
    expect(runCalc('bogus' as CalcName, [1])).toBeNull();
  });

  it('finds a minimum later in the column', () => {
    expect(runCalc('min', [5, 2, 8])).toBe(2);
  });

  it('returns null for empty input', () => {
    const names: CalcName[] = [
      'first',
      'last',
      'min',
      'max',
      'sum',
      'mean',
      'median',
      'count',
      'change',
      'pct_change',
      'mean_diff',
    ];
    for (const name of names) {
      expect(runCalc(name, [])).toBeNull();
    }
  });

  it('computes the median for even and odd lengths', () => {
    expect(runCalc('median', [1, 2, 3, 4])).toBe(2.5);
    expect(runCalc('median', [5, 1, 3])).toBe(3);
  });
});

describe('formatNumber', () => {
  it('uses zero digits for integers by default', () => {
    expect(formatNumber(1234, { lang: 'en-US' })).toBe('1,234');
  });

  it('uses two digits for non-integers by default', () => {
    expect(formatNumber(1234.5, { lang: 'en-US' })).toBe('1,234.50');
  });

  it('honours explicit digits and locale', () => {
    expect(formatNumber(1234.567, { digits: 1, lang: 'en-US' })).toBe('1,234.6');
    expect(formatNumber(1234, { digits: 2, lang: 'en-US' })).toBe('1,234.00');
  });

  it('falls back when the locale is invalid', () => {
    expect(formatNumber(1.5, { digits: 1, lang: 'not a locale!' })).toBe('1.5');
  });
});

describe('resolveStat', () => {
  it('uses a literal number with unit and default digits', () => {
    expect(resolveStat(docWith([]), stat({ value: 42, unit: '%' }))).toEqual({ text: '42%', value: 42 });
    expect(resolveStat(docWith([]), stat({ value: 1.5, digits: 1 }))).toEqual({ text: '1.5', value: 1.5 });
  });

  it('uses a literal string without a numeric value', () => {
    expect(resolveStat(docWith([]), stat({ value: 'n/a', unit: '!' }))).toEqual({
      text: 'n/a!',
      value: null,
    });
  });

  it('prefixes positive values with a sign when requested', () => {
    const doc = docWith([table]);
    expect(resolveStat(doc, stat({ from: 't1', col: 'n', calc: 'change', sign: true }))).toEqual({
      text: '+2',
      value: 2,
    });
    expect(resolveStat(doc, stat({ from: 't1', col: 'n', calc: 'pct_change', unit: '%', sign: true }))).toEqual({
      text: '+200%',
      value: 200,
    });
    expect(resolveStat(doc, stat({ value: 42, sign: true }))).toEqual({ text: '+42', value: 42 });
    expect(resolveStat(doc, stat({ value: 0, sign: true }))).toEqual({ text: '0', value: 0 });

    const negative = docWith([
      { t: 'table', id: 't1', cols: ['n'], rows: [[5], [2]] },
    ]);
    expect(resolveStat(negative, stat({ from: 't1', col: 'n', calc: 'change', sign: true }))).toEqual({
      text: '-3',
      value: -3,
    });
  });

  it('computes stats from a table column', () => {
    const doc = docWith([table]);
    expect(resolveStat(doc, stat({ from: 't1', col: 'n', calc: 'sum', unit: ' kg' }))).toEqual({
      text: '6 kg',
      value: 6,
    });
    expect(resolveStat(doc, stat({ from: 't1', col: 'n', calc: 'mean' }))).toEqual({
      text: '2',
      value: 2,
    });
    expect(resolveStat(doc, stat({ from: 't1', col: 'mixed', calc: 'mean' }))).toEqual({
      text: '4',
      value: 4,
    });
  });

  it('uses two digits when inputs or results are not integers', () => {
    const doc = docWith([
      {
        t: 'table',
        id: 't1',
        cols: ['n'],
        rows: [[1.5], [2.5]],
      },
    ]);
    expect(resolveStat(doc, stat({ from: 't1', col: 'n', calc: 'mean' }))).toEqual({
      text: '2.00',
      value: 2,
    });
  });

  it('uses two digits for a first value when the column has decimals', () => {
    const doc = docWith([
      { t: 'table', id: 't1', cols: ['n'], rows: [[100], [123.45]] },
    ]);
    expect(resolveStat(doc, stat({ from: 't1', col: 'n', calc: 'first' }))).toEqual({
      text: '100.00',
      value: 100,
    });
  });

  it('honours explicit digits', () => {
    const doc = docWith([table]);
    expect(resolveStat(doc, stat({ from: 't1', col: 'n', calc: 'mean', digits: 1 }))).toEqual({
      text: '2.0',
      value: 2,
    });
  });

  it('returns empty text for empty or missing data', () => {
    const doc = docWith([table]);
    expect(resolveStat(doc, stat({ from: 't1', col: 'empty', calc: 'sum' }))).toEqual({
      text: '',
      value: null,
    });
    expect(resolveStat(doc, stat({ from: 'missing', col: 'n', calc: 'sum' }))).toEqual({
      text: '',
      value: null,
    });
    expect(resolveStat(doc, stat({ from: 't1', col: 'missing', calc: 'sum' }))).toEqual({
      text: '',
      value: null,
    });
  });

  it('returns empty text for incomplete computed stats', () => {
    expect(resolveStat(docWith([table]), stat({ from: 't1', col: 'n' }))).toEqual({
      text: '',
      value: null,
    });
  });
});
