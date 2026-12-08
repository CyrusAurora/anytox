import { describe, expect, it } from 'vitest';
import { renderChart } from '../src/render/chart.js';
import type { ChartBlock, TableBlock } from '../src/schema.js';

const table: TableBlock = {
  t: 'table',
  id: 't1',
  cols: ['month', 'sales', 'profit'],
  rows: [
    ['Jan', 10, 2],
    ['Feb', 20, 5],
    ['Mar', 30, 'n/a'],
  ],
};

function chart(overrides: Partial<ChartBlock> = {}): ChartBlock {
  return { t: 'chart', type: 'line', from: 't1', x: 'month', y: ['sales'], ...overrides };
}

function yTickLabels(svg: string): string[] {
  return Array.from(svg.matchAll(/<text[^>]*text-anchor="end"[^>]*>([^<]*)<\/text>/g), (match) => match[1]).filter(
    (label) => !label.includes('%'),
  );
}

describe('renderChart structure', () => {
  it('renders a line chart as an accessible figure', () => {
    const svg = renderChart(chart({ title: 'Revenue' }), table, { lang: 'en-US' });

    expect(svg).toContain('<figure class="ax-chart">');
    expect(svg).toContain('<figcaption>Revenue</figcaption>');
    expect(svg).toContain('viewBox="0 0 640 360"');
    expect(svg).toContain('role="img"');
    expect(svg).toContain('<path');
    expect(svg).toContain('<circle');
    expect(svg).toContain('<title>');
    expect(svg).toContain('var(--ax-c1)');
    expect(svg).not.toContain('var(--ax-line)');
    expect(svg).toContain('stroke="currentColor" opacity="0.10"');
    expect(svg).toContain('stroke="currentColor" opacity="0.35"');
    expect(svg).toContain('opacity="0.6"');
    expect(svg).toContain('Jan');
  });

  it('places the title above the chart and omits it when absent', () => {
    const titled = renderChart(chart({ title: 'Revenue' }), table);
    const untitled = renderChart(chart(), table);

    expect(titled).toMatch(/^<figure class="ax-chart"><figcaption>Revenue<\/figcaption><svg /);
    expect(untitled).not.toContain('<figcaption');
  });

  it('renders area charts with a filled region', () => {
    const svg = renderChart(chart({ type: 'area', y: ['sales', 'profit'] }), table);

    expect(svg).toContain('fill-opacity="0.18"');
    expect(svg).toContain('var(--ax-c2)');
    expect(svg).toContain('class="ax-legend"');
    expect(svg).toContain('>sales<');
    expect(svg).toContain('>profit<');
  });

  it('renders grouped bars for multiple series', () => {
    const svg = renderChart(chart({ type: 'bar', y: ['sales', 'profit'] }), table);

    expect(svg).toContain('<rect');
    expect(svg).toContain('rx="3"');
    expect(svg).toContain('var(--ax-c1)');
    expect(svg).toContain('var(--ax-c2)');
    expect(svg).toContain('class="ax-legend"');
  });

  it('renders pies as donut slices', () => {
    const svg = renderChart(chart({ type: 'pie', y: ['sales'] }), table);

    expect(svg).toContain('<path');
    expect(svg).toContain('fill="var(--ax-c1)"');
    expect(svg).toContain('<title>Jan:');
  });

  it('renders a single pie slice as a full ring', () => {
    const single: TableBlock = {
      t: 'table',
      id: 't1',
      cols: ['month', 'sales'],
      rows: [['Only', 12]],
    };
    const svg = renderChart(chart({ type: 'pie', y: ['sales'] }), single);

    expect(svg).toContain('<circle');
    expect(svg).toContain('stroke="var(--ax-c1)"');
  });
});

describe('renderChart labels and sizing', () => {
  it('shows raw cell values on the x-axis without number formatting', () => {
    const years: TableBlock = {
      t: 'table',
      id: 't1',
      cols: ['year', 'sales'],
      rows: [
        [1959, 10],
        [1960, 12],
      ],
    };
    const svg = renderChart(chart({ x: 'year' }), years, { lang: 'en-US' });

    expect(svg).toContain('>1959<');
    expect(svg).toContain('>1960<');
    expect(svg).not.toContain('>1,959<');
  });

  it('uses 13px for ticks and legend text', () => {
    const svg = renderChart(chart({ y: ['sales', 'profit'] }), table);

    expect(svg).toContain('font-size="13"');
    expect(svg).not.toContain('font-size="11"');
    expect(svg).not.toContain('font-size="12"');
  });

  it('leaves enough left padding for the widest y tick label', () => {
    const large: TableBlock = {
      t: 'table',
      id: 't1',
      cols: ['month', 'sales'],
      rows: [
        ['Jan', 1000000],
        ['Feb', 9000000],
      ],
    };
    const svg = renderChart(chart(), large, { lang: 'en-US' });
    const firstTick = /<text x="([^"]+)" y="[^"]*" text-anchor="end"[^>]*>([^<]*)<\/text>/.exec(svg);

    expect(firstTick).not.toBeNull();
    const padding = Number(firstTick?.[1]);
    const label = firstTick?.[2] ?? '';
    expect(padding).toBeGreaterThanOrEqual(Math.ceil(label.length * 7.5));
  });
});

describe('renderChart point markers', () => {
  it('draws visible markers for up to 24 points', () => {
    const rows = Array.from({ length: 24 }, (_, index) => [`P${index}`, index + 1]);
    const many: TableBlock = { t: 'table', id: 't1', cols: ['month', 'sales'], rows };
    const svg = renderChart(chart(), many);

    expect(Array.from(svg.matchAll(/<circle[^>]*r="3"/g))).toHaveLength(24);
    expect(svg).not.toContain('r="6"');
  });

  it('keeps tooltips on invisible circles past 24 points', () => {
    const rows = Array.from({ length: 30 }, (_, index) => [`P${index}`, index + 1]);
    const many: TableBlock = { t: 'table', id: 't1', cols: ['month', 'sales'], rows };
    const svg = renderChart(chart(), many);

    expect(svg).not.toContain('r="3"');
    expect(Array.from(svg.matchAll(/<circle[^>]*r="6" fill="transparent"/g))).toHaveLength(30);
    expect(svg).toContain('<title>P0: 1</title>');
  });

  it('uses a 2.5px line with round joins and caps', () => {
    const svg = renderChart(chart(), table);

    expect(svg).toContain('stroke-width="2.5"');
    expect(svg).toContain('stroke-linejoin="round"');
    expect(svg).toContain('stroke-linecap="round"');
  });
});

describe('renderChart pie legend and center', () => {
  const pieTable: TableBlock = {
    t: 'table',
    id: 't1',
    cols: ['name', 'sales'],
    rows: [
      ['Alpha', 34.1],
      ['Beta', 65.9],
    ],
  };

  it('adds a legend with percentages and the total in the donut center', () => {
    const svg = renderChart(
      { t: 'chart', type: 'pie', from: 't1', x: 'name', y: ['sales'], title: 'Share' },
      pieTable,
    );

    expect(svg).toContain('class="ax-pie-legend"');
    expect(svg).toContain('>Alpha<');
    expect(svg).toContain('>Beta<');
    expect(svg).toContain('34.1%');
    expect(svg).toContain('65.9%');
    expect(svg).toContain('font-size="22"');
    expect(svg).toContain('font-weight="bold"');
    expect(svg).toContain('>100<');
    expect(svg).toContain('>sales<');
    expect(svg).toContain('opacity="0.6"');
  });

  it('places the legend below when there are more than six slices', () => {
    const rows = Array.from({ length: 8 }, (_, index) => [`S${index + 1}`, index + 1]);
    const many: TableBlock = { t: 'table', id: 't1', cols: ['name', 'sales'], rows };
    const svg = renderChart({ t: 'chart', type: 'pie', from: 't1', x: 'name', y: ['sales'] }, many);

    expect(svg).toContain('class="ax-pie-legend"');
    expect(svg).toContain('>S8<');
    expect(svg).toContain('%');
  });
});

describe('renderChart data handling', () => {
  it('combines slices beyond eight into Other', () => {
    const rows = Array.from({ length: 10 }, (_, index) => [`Row ${index + 1}`, index + 1]);
    const many: TableBlock = { t: 'table', id: 't1', cols: ['month', 'sales'], rows };
    const svg = renderChart(chart({ type: 'pie', y: ['sales'] }), many);

    expect(svg).toContain('<title>Other:');
    expect(svg).not.toContain('<title>Row 9:');
    expect(yTickLabels(svg)).toHaveLength(0);
  });

  it('shows No data for empty numeric data', () => {
    const empty: TableBlock = {
      t: 'table',
      id: 't1',
      cols: ['month', 'sales'],
      rows: [
        ['Jan', 'n/a'],
        ['Feb', null],
      ],
    };

    expect(renderChart(chart(), empty)).toContain('No data');
    expect(renderChart(chart({ type: 'pie' }), empty)).toContain('No data');
  });

  it('skips non-numeric cells without failing', () => {
    const svg = renderChart(chart({ y: ['profit'] }), table);

    expect(svg).toContain('<title>Jan: 2</title>');
    expect(svg).toContain('<title>Feb: 5</title>');
    expect(svg).not.toContain('Mar: ');
  });

  it('escapes labels, titles, and tooltips', () => {
    const risky: TableBlock = {
      t: 'table',
      id: 't1',
      cols: ['month', 'sales'],
      rows: [['<Jan>', 5]],
    };
    const svg = renderChart(chart({ title: '<Sales & "more">', y: ['sales'] }), risky);

    expect(svg).toContain('&lt;Jan&gt;');
    expect(svg).toContain('&lt;Sales &amp; &quot;more&quot;&gt;');
    expect(svg).not.toContain('<Jan>');
    expect(svg).not.toContain('<Sales &');
  });

  it('uses nice ticks with four to six y labels', () => {
    const scaleTable: TableBlock = {
      t: 'table',
      id: 't1',
      cols: ['month', 'sales'],
      rows: [
        ['Jan', 0],
        ['Feb', 1000],
      ],
    };
    const svg = renderChart(chart({ title: 'Scale' }), scaleTable, { lang: 'en-US' });
    const labels = yTickLabels(svg).map((label) => Number(label.replace(/[^0-9.-]/g, '')));

    expect(labels.length).toBeGreaterThanOrEqual(4);
    expect(labels.length).toBeLessThanOrEqual(6);

    const ticks = [...labels].sort((a, b) => a - b);
    const step = ticks[1] - ticks[0];
    expect(step).toBeGreaterThan(0);
    for (let index = 2; index < ticks.length; index += 1) {
      expect(Number((ticks[index] - ticks[index - 1]).toPrecision(12))).toBe(step);
    }

    const exponent = Math.floor(Math.log10(step));
    const fraction = Number((step / 10 ** exponent).toPrecision(12));
    expect([1, 2, 5, 10]).toContain(fraction);
  });
});
