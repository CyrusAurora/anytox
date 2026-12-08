import { describe, expect, it } from 'vitest';
import { CALCS, normalize, THEMES, validate } from '../src/schema.js';
import type { Doc } from '../src/schema.js';

function doc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { v: 1, title: 'Example', sections: [], ...overrides };
}

describe('constants', () => {
  it('exposes the supported themes and calcs', () => {
    expect(THEMES).toEqual(['paper', 'ink', 'studio', 'sage', 'mono', 'dusk']);
    expect(CALCS).toContain('mean_diff');
    expect(CALCS).toHaveLength(11);
  });
});

describe('validate basics', () => {
  it('accepts a minimal document', () => {
    expect(validate(doc())).toEqual([]);
  });

  it('rejects non-objects', () => {
    expect(validate(null)).toEqual([{ path: '', message: 'Document must be an object' }]);
    expect(validate('doc')).toHaveLength(1);
  });

  it('requires v to be 1', () => {
    const issues = validate(doc({ v: 2 }));
    expect(issues.some((issue) => issue.path === '/v')).toBe(true);
  });

  it('requires a non-empty title', () => {
    expect(validate(doc({ title: '' })).some((issue) => issue.path === '/title')).toBe(true);
    expect(validate(doc({ title: '   ' })).some((issue) => issue.path === '/title')).toBe(true);
    expect(validate(doc({ title: 3 })).some((issue) => issue.path === '/title')).toBe(true);
  });

  it('requires sections to be an array', () => {
    expect(validate(doc({ sections: {} }))).toContainEqual({
      path: '/sections',
      message: 'sections must be an array',
    });
  });

  it('validates theme and view', () => {
    expect(validate(doc({ theme: 'neon' })).some((issue) => issue.path === '/theme')).toBe(true);
    expect(validate(doc({ view: 'grid' })).some((issue) => issue.path === '/view')).toBe(true);
    expect(validate(doc({ theme: 'ink', view: 'deck' }))).toEqual([]);
  });

  it('rejects non-object sections and blocks', () => {
    expect(validate(doc({ sections: [null] })).some((issue) => issue.path === '/sections/0')).toBe(true);
    expect(
      validate(doc({ sections: [{ id: 's1', blocks: [null] }] })).some(
        (issue) => issue.path === '/sections/0/blocks/0',
      ),
    ).toBe(true);
  });

  it('requires section blocks to be an array', () => {
    expect(
      validate(doc({ sections: [{ id: 's1', blocks: 'no' }] })).some(
        (issue) => issue.path === '/sections/0/blocks',
      ),
    ).toBe(true);
  });

  it('reports unknown block types', () => {
    const issues = validate(doc({ sections: [{ id: 's1', blocks: [{ t: 'video' }] }] }));
    expect(issues).toContainEqual({ path: '/sections/0/blocks/0/t', message: 'Unknown block type' });
  });
});

describe('validate ids', () => {
  it('requires unique section ids', () => {
    const issues = validate(
      doc({
        sections: [
          { id: 'same', blocks: [] },
          { id: 'same', blocks: [] },
        ],
      }),
    );
    expect(issues).toContainEqual({ path: '/sections/1/id', message: 'Section ids must be unique' });
  });

  it('requires unique table ids across the document', () => {
    const table = { t: 'table', id: 'dup', cols: ['a'], rows: [[1]] };
    const issues = validate(
      doc({
        sections: [
          { id: 's1', blocks: [table] },
          { id: 's2', blocks: [table] },
        ],
      }),
    );
    expect(issues).toContainEqual({ path: '/sections/1/blocks/0/id', message: 'Table ids must be unique' });
  });

  it('ignores unknown fields', () => {
    expect(validate(doc({ surprise: true, sections: [{ id: 's1', blocks: [], extra: 1 }] }))).toEqual([]);
  });

  it('accepts sections and tables without ids', () => {
    expect(
      validate(doc({ sections: [{ blocks: [{ t: 'table', cols: ['a'], rows: [[1]] }] }] })),
    ).toEqual([]);
  });
});

describe('validate tables', () => {
  it('requires cols and rows arrays', () => {
    const missingCols = validate(doc({ sections: [{ id: 's1', blocks: [{ t: 'table', id: 't1', rows: [] }] }] }));
    expect(missingCols.some((issue) => issue.path === '/sections/0/blocks/0/cols')).toBe(true);

    const missingRows = validate(doc({ sections: [{ id: 's1', blocks: [{ t: 'table', id: 't1', cols: [] }] }] }));
    expect(missingRows.some((issue) => issue.path === '/sections/0/blocks/0/rows')).toBe(true);
  });

  it('requires every row to match the column count', () => {
    const issues = validate(
      doc({
        sections: [
          {
            id: 's1',
            blocks: [{ t: 'table', id: 't1', cols: ['a', 'b'], rows: [[1, 2], [3]] }],
          },
        ],
      }),
    );
    expect(issues).toContainEqual({
      path: '/sections/0/blocks/0/rows/1',
      message: 'Each row must have the same length as cols',
    });
  });
});

describe('validate images', () => {
  const wrap = (src: unknown, assets?: Record<string, string>) =>
    validate(
      doc({
        sections: [{ id: 's1', blocks: [{ t: 'img', src }] }],
        ...(assets ? { assets } : {}),
      }),
    );

  it('accepts data, https, and known asset sources', () => {
    expect(wrap('data:image/png;base64,abc')).toEqual([]);
    expect(wrap('https://example.test/a.png')).toEqual([]);
    expect(wrap('asset:logo', { logo: 'data:image/png;base64,abc' })).toEqual([]);
  });

  it('rejects other schemes and missing assets', () => {
    expect(wrap('http://example.test/a.png').some((issue) => issue.path === '/sections/0/blocks/0/src')).toBe(true);
    expect(wrap('javascript:alert(1)').some((issue) => issue.path === '/sections/0/blocks/0/src')).toBe(true);
    expect(wrap(42).some((issue) => issue.path === '/sections/0/blocks/0/src')).toBe(true);
    expect(wrap('asset:missing', { logo: 'data:,' })).toContainEqual({
      path: '/sections/0/blocks/0/src',
      message: 'Missing asset: missing',
    });
    expect(wrap('asset:missing')).toContainEqual({
      path: '/sections/0/blocks/0/src',
      message: 'Missing asset: missing',
    });
  });
});

const chartDoc = (chart: Record<string, unknown>) =>
  doc({
    sections: [
      {
        id: 's1',
        blocks: [
          { t: 'table', id: 't1', cols: ['x', 'y', 'z'], rows: [[1, 2, 3]] },
          { t: 'chart', ...chart },
        ],
      },
    ],
  });

describe('validate charts', () => {
  it('accepts charts pointing at table columns', () => {
    expect(validate(chartDoc({ type: 'line', from: 't1', x: 'x', y: ['y', 'z'] }))).toEqual([]);
    expect(validate(chartDoc({ type: 'pie', from: 't1', x: 'x', y: ['y'] }))).toEqual([]);
  });

  it('rejects missing tables, x, and y columns', () => {
    expect(validate(chartDoc({ type: 'line', from: 'nope', x: 'x', y: ['y'] }))).toContainEqual({
      path: '/sections/0/blocks/1/from',
      message: 'chart.from must reference an existing table',
    });

    const issues = validate(chartDoc({ type: 'line', from: 't1', x: 'bad', y: ['nope'] }));
    expect(issues.some((issue) => issue.path === '/sections/0/blocks/1/x')).toBe(true);
    expect(issues.some((issue) => issue.path === '/sections/0/blocks/1/y/0')).toBe(true);
  });

  it('requires y to be an array', () => {
    expect(validate(chartDoc({ type: 'bar', from: 't1', x: 'x', y: 'y' }))).toContainEqual({
      path: '/sections/0/blocks/1/y',
      message: 'chart.y must be an array',
    });
  });

  it('rejects a chart whose from is not a string', () => {
    expect(validate(chartDoc({ type: 'line', from: 42, x: 'x', y: ['y'] }))).toContainEqual({
      path: '/sections/0/blocks/1/from',
      message: 'chart.from must reference an existing table',
    });
  });

  it('handles a table whose cols are not an array', () => {
    const issues = validate(
      doc({
        sections: [
          {
            id: 's1',
            blocks: [
              { t: 'table', id: 't1', cols: 'a', rows: [] },
              { t: 'chart', type: 'line', from: 't1', x: 'x', y: ['y'] },
            ],
          },
        ],
      }),
    );
    expect(issues.some((issue) => issue.path === '/sections/0/blocks/0/cols')).toBe(true);
    expect(issues.some((issue) => issue.path === '/sections/0/blocks/1/x')).toBe(true);
  });
});

const statDoc = (stat: Record<string, unknown>) =>
  doc({
    sections: [
      {
        id: 's1',
        blocks: [
          { t: 'table', id: 't1', cols: ['x', 'y'], rows: [[1, 2]] },
          { t: 'stat', label: 'S', ...stat },
        ],
      },
    ],
  });

describe('validate stats', () => {
  it('accepts literal values and computed stats', () => {
    expect(validate(statDoc({ value: 42 }))).toEqual([]);
    expect(validate(statDoc({ value: 'n/a' }))).toEqual([]);
    expect(validate(statDoc({ from: 't1', col: 'y', calc: 'mean' }))).toEqual([]);
  });

  it('requires value or from, col, and calc', () => {
    const issues = validate(statDoc({}));
    expect(issues).toContainEqual({
      path: '/sections/0/blocks/1',
      message: 'stat needs value or from, col, and calc',
    });
    expect(validate(statDoc({ from: 't1', col: 'y' })).some((issue) => issue.path === '/sections/0/blocks/1')).toBe(
      true,
    );
  });

  it('validates the sign flag', () => {
    expect(validate(statDoc({ value: 1, sign: true }))).toEqual([]);
    expect(validate(statDoc({ value: 1, sign: false }))).toEqual([]);
    expect(validate(statDoc({ value: 1, sign: 'yes' }))).toContainEqual({
      path: '/sections/0/blocks/1/sign',
      message: 'stat.sign must be a boolean',
    });
  });

  it('validates calc names', () => {
    expect(validate(statDoc({ from: 't1', col: 'y', calc: 'bogus' }))).toContainEqual({
      path: '/sections/0/blocks/1/calc',
      message: 'calc must be a known calc name',
    });
    expect(validate(statDoc({ value: 1, calc: 'bogus' })).some((issue) => issue.path === '/sections/0/blocks/1/calc')).toBe(
      true,
    );
  });

  it('validates literal value type', () => {
    expect(validate(statDoc({ value: null }))).toContainEqual({
      path: '/sections/0/blocks/1/value',
      message: 'stat.value must be a string or number',
    });
  });

  it('rejects missing table and column references', () => {
    expect(validate(statDoc({ from: 'nope', col: 'y', calc: 'sum' }))).toContainEqual({
      path: '/sections/0/blocks/1/from',
      message: 'stat.from must reference an existing table',
    });
    expect(validate(statDoc({ from: 't1', col: 'nope', calc: 'sum' }))).toContainEqual({
      path: '/sections/0/blocks/1/col',
      message: 'stat.col must be a column of the referenced table',
    });
  });
});

describe('normalize', () => {
  it('fills defaults without mutating the input', () => {
    const input = {
      v: 1,
      title: 'T',
      sections: [{ id: '', blocks: [] }],
    } as unknown as Doc;
    const output = normalize(input);

    expect(output).not.toBe(input);
    expect(output.theme).toBe('paper');
    expect(output.view).toBe('page');
    expect(output.sections[0].id).toBe('s1');
    expect(input.theme).toBeUndefined();
    expect(input.sections[0].id).toBe('');
  });

  it('fills missing section and table ids', () => {
    const input = {
      v: 1,
      title: 'T',
      sections: [
        { id: '', blocks: [{ t: 'table', id: '', cols: ['a'], rows: [[1]] }] },
        { id: 'kept', blocks: [{ t: 'table', id: '', cols: ['a'], rows: [[2]] }] },
      ],
    } as unknown as Doc;
    const output = normalize(input);

    expect(output.sections.map((section) => section.id)).toEqual(['s1', 'kept']);
    expect(output.sections[0].blocks[0]).toMatchObject({ id: 't1' });
    expect(output.sections[1].blocks[0]).toMatchObject({ id: 't2' });
  });

  it('coerces numeric cells and keeps other text', () => {
    const input = {
      v: 1,
      title: 'T',
      sections: [
        {
          id: 's1',
          blocks: [
            {
              t: 'table',
              id: 't1',
              cols: ['a', 'b', 'c', 'd'],
              rows: [[' 42 ', '3.5', '', 'text'], ['-1e2', '0', null, '7 apples']],
            },
          ],
        },
      ],
    } as unknown as Doc;
    const output = normalize(input);
    const table = output.sections[0].blocks[0];
    expect(table.t).toBe('table');
    if (table.t === 'table') {
      expect(table.rows).toEqual([
        [42, 3.5, null, 'text'],
        [-100, 0, null, '7 apples'],
      ]);
      expect(input.sections[0].blocks[0]).toMatchObject({
        rows: [[' 42 ', '3.5', '', 'text'], ['-1e2', '0', null, '7 apples']],
      });
    }
  });

  it('keeps numeric-looking cells that overflow', () => {
    const input = {
      v: 1,
      title: 'T',
      sections: [
        {
          id: 's1',
          blocks: [{ t: 'table', id: 't1', cols: ['a'], rows: [['1e999']] }],
        },
      ],
    } as unknown as Doc;
    const output = normalize(input);
    const table = output.sections[0].blocks[0];
    expect(table.t === 'table' ? table.rows : null).toEqual([['1e999']]);
  });

  it('preserves existing theme, view, and ids', () => {
    const input: Doc = {
      v: 1,
      title: 'T',
      theme: 'ink',
      view: 'deck',
      sections: [{ id: 'intro', blocks: [{ t: 'p', text: '**hi**' }] }],
    };
    const output = normalize(input);
    expect(output.theme).toBe('ink');
    expect(output.view).toBe('deck');
    expect(output.sections[0].id).toBe('intro');
    expect(output.sections[0].blocks[0]).toEqual({ t: 'p', text: '**hi**' });
  });
});

describe('validate lists', () => {
  const listDoc = (items: unknown) =>
    doc({ sections: [{ id: 's1', blocks: [{ t: 'list', items }] }] });

  it('accepts string items and one level of nested items', () => {
    expect(validate(listDoc(['One', 'Two']))).toEqual([]);
    expect(
      validate(listDoc(['One', { text: 'Parent', items: ['Child one', 'Child two'] }])),
    ).toEqual([]);
  });

  it('requires items to be an array', () => {
    expect(validate(listDoc('One'))).toContainEqual({
      path: '/sections/0/blocks/0/items',
      message: 'list.items must be an array',
    });
  });

  it('rejects malformed nested items', () => {
    expect(validate(listDoc([{ text: 3, items: [] }]))).toContainEqual({
      path: '/sections/0/blocks/0/items/0',
      message: 'list item must be a string or { text, items }',
    });
    expect(validate(listDoc([{ text: 'Parent', items: [1] }]))).toContainEqual({
      path: '/sections/0/blocks/0/items/0/items/0',
      message: 'nested list item must be a string',
    });
  });
});
