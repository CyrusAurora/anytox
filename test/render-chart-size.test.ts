import { describe, expect, it } from 'vitest';
import { renderChart } from '../src/render/chart.js';
import type { ChartBlock, TableBlock } from '../src/schema.js';

const table: TableBlock = {
  t: 'table',
  id: 't1',
  cols: ['month', 'sales'],
  rows: Array.from({ length: 12 }, (_, index) => [`M${index + 1}`, index + 1]),
};

const chart: ChartBlock = { t: 'chart', type: 'line', from: 't1', x: 'month', y: ['sales'] };

function xLabels(svg: string): string[] {
  return Array.from(svg.matchAll(/<text[^>]*text-anchor="middle"[^>]*>([^<]*)<\/text>/g), (match) => match[1]);
}

describe('renderChart sizing', () => {
  it('defaults to a 640x360 viewBox', () => {
    expect(renderChart(chart, table)).toContain('viewBox="0 0 640 360"');
  });

  it('uses explicit width and height for the viewBox', () => {
    expect(renderChart(chart, table, { width: 340, height: 240 })).toContain('viewBox="0 0 340 240"');
  });

  it('shows fewer x labels at 340px but keeps at least two', () => {
    const wide = xLabels(renderChart(chart, table, { width: 640 }));
    const narrow = xLabels(renderChart(chart, table, { width: 340 }));

    expect(narrow.length).toBeGreaterThanOrEqual(2);
    expect(narrow.length).toBeLessThan(wide.length);
  });

  it('keeps chart fonts at 13px when resized', () => {
    const svg = renderChart(chart, table, { width: 340, height: 360 });
    expect(svg).toContain('font-size="13"');
  });
});
