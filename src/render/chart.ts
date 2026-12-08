import { formatNumber } from '../calc.js';
import { escapeHtml } from '../inline.js';
import type { Cell, ChartBlock, TableBlock } from '../schema.js';

export interface ChartOptions {
  lang?: string;
  width?: number;
  height?: number;
}

interface Series {
  name: string;
  values: (number | null)[];
}

interface ChartData {
  labels: string[];
  series: Series[];
}

interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

interface Plot {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
  label: string;
  value: number;
}

interface Slice {
  label: string;
  value: number;
  color: string;
}

const WIDTH = 640;
const HEIGHT = 360;
const PAD = { top: 28, right: 24, bottom: 48, left: 48 };
const MAX_LABELS = 8;
const MAX_PIE_SLICES = 8;
const MAX_VISIBLE_POINTS = 24;
const TICK_FONT_SIZE = 13;

function clean(value: number): number {
  return Number(value.toPrecision(12));
}

function labelText(cell: Cell | undefined): string {
  return cell === null || cell === undefined ? '' : String(cell);
}

function color(index: number): string {
  return `var(--ax-c${(index % 6) + 1})`;
}

function readData(block: ChartBlock, table: TableBlock): ChartData {
  const xIndex = table.cols.indexOf(block.x);
  const labels = table.rows.map((row) => (xIndex === -1 ? '' : labelText(row[xIndex])));
  const series = block.y.map((name) => {
    const index = table.cols.indexOf(name);
    return {
      name,
      values: table.rows.map((row) => {
        const value = index === -1 ? null : row[index];
        return typeof value === 'number' && Number.isFinite(value) ? value : null;
      }),
    };
  });
  return { labels, series };
}

function buildScale(min: number, max: number, step: number): Scale {
  const low = clean(Math.floor(min / step) * step);
  const high = clean(Math.ceil(max / step) * step);
  const count = Math.round((high - low) / step);
  const ticks: number[] = [];
  for (let index = 0; index <= count; index += 1) {
    ticks.push(clean(low + index * step));
  }
  return { min: low, max: high, ticks };
}

function niceScale(min: number, max: number): Scale {
  let low = min;
  let high = max;
  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    low = 0;
    high = 1;
  }
  if (low === high) {
    const pad = Math.abs(low) * 0.1 || 1;
    low -= pad;
    high += pad;
  }

  const exponent = Math.floor(Math.log10((high - low) / 5));
  const candidates: number[] = [];
  for (let power = exponent - 1; power <= exponent + 1; power += 1) {
    for (const factor of [1, 2, 5]) {
      candidates.push(factor * 10 ** power);
    }
  }

  let best: Scale | null = null;
  let fallback: Scale | null = null;
  for (const step of candidates) {
    if (!(step > 0)) {
      continue;
    }
    const scale = buildScale(low, high, step);
    const size = scale.ticks.length;
    if (fallback === null || Math.abs(size - 5) < Math.abs(fallback.ticks.length - 5)) {
      fallback = scale;
    }
    if (size >= 4 && size <= 6 && (best === null || Math.abs(size - 5) < Math.abs(best.ticks.length - 5))) {
      best = scale;
    }
  }
  return best ?? fallback ?? { min: low, max: high, ticks: [low, high] };
}

function tickDigits(scale: Scale): number {
  if (scale.ticks.length < 2) {
    return 0;
  }
  const step = Math.abs(scale.ticks[1] - scale.ticks[0]);
  if (!(step > 0) || step >= 1) {
    return 0;
  }
  return Math.min(6, Math.ceil(-Math.log10(step)));
}

function tickLabels(scale: Scale, lang?: string): string[] {
  const digits = tickDigits(scale);
  return scale.ticks.map((tick) => formatNumber(tick, { digits, lang }));
}

function yPosition(value: number, scale: Scale, plot: Plot): number {
  return plot.top + ((scale.max - value) / (scale.max - scale.min)) * plot.height;
}

function displayWidth(value: string): number {
  let units = 0;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6);
    units += wide ? 2 : 1;
  }
  return units;
}

function truncate(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length <= max ? value : `${chars.slice(0, max - 1).join('')}…`;
}

function renderLegend(series: Series[], left: number, width: number): { svg: string; height: number } {
  const maxWidth = width - left - PAD.right;
  const rowHeight = 20;
  const gap = 18;
  const parts: string[] = [];
  let x = left;
  let row = 0;

  series.forEach((item, index) => {
    const width = Math.max(32, displayWidth(item.name) * 7.5 + 22);
    if (x > left && x + width > left + maxWidth) {
      row += 1;
      x = left;
    }
    const y = 18 + row * rowHeight;
    parts.push(`<rect x="${clean(x)}" y="${clean(y - 10)}" width="10" height="10" rx="2" fill="${color(index)}"/>`);
    parts.push(
      `<text x="${clean(x + 14)}" y="${clean(y)}" fill="currentColor" font-size="${TICK_FONT_SIZE}">${escapeHtml(
        item.name,
      )}</text>`,
    );
    x += width + gap;
  });

  return { svg: `<g class="ax-legend">${parts.join('')}</g>`, height: (row + 1) * rowHeight };
}

function renderAxes(scale: Scale, plot: Plot, labels: string[]): string {
  const parts: string[] = [];

  scale.ticks.forEach((tick, index) => {
    const y = yPosition(tick, scale, plot);
    parts.push(
      `<line x1="${plot.left}" y1="${clean(y)}" x2="${clean(plot.left + plot.width)}" y2="${clean(y)}" stroke="currentColor" opacity="0.10" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${plot.left - 8}" y="${clean(y + 4)}" text-anchor="end" fill="currentColor" opacity="0.6" font-size="${TICK_FONT_SIZE}">${escapeHtml(
        labels[index] ?? '',
      )}</text>`,
    );
  });

  parts.push(
    `<line x1="${plot.left}" y1="${plot.top}" x2="${plot.left}" y2="${clean(plot.top + plot.height)}" stroke="currentColor" opacity="0.35" stroke-width="1"/>`,
  );
  parts.push(
    `<line x1="${plot.left}" y1="${clean(plot.top + plot.height)}" x2="${clean(plot.left + plot.width)}" y2="${clean(
      plot.top + plot.height,
    )}" stroke="currentColor" opacity="0.35" stroke-width="1"/>`,
  );

  return parts.join('');
}

function xPositions(type: ChartBlock['type'], count: number, plot: Plot): number[] {
  if (count === 0) {
    return [];
  }
  if (type === 'bar') {
    const band = plot.width / count;
    return Array.from({ length: count }, (_, index) => plot.left + band * (index + 0.5));
  }
  if (count === 1) {
    return [plot.left + plot.width / 2];
  }
  return Array.from({ length: count }, (_, index) => plot.left + (index / (count - 1)) * plot.width);
}

function renderXLabels(labels: string[], positions: number[], plot: Plot, maxLabels: number): string {
  const step = Math.max(1, Math.ceil(labels.length / maxLabels));
  const y = plot.top + plot.height + 22;

  return labels
    .map((label, index) => {
      const x = positions[index];
      if (index % step !== 0 || x === undefined) {
        return '';
      }
      return `<text x="${clean(x)}" y="${clean(y)}" text-anchor="middle" fill="currentColor" opacity="0.6" font-size="${TICK_FONT_SIZE}">${escapeHtml(
        truncate(label, 16),
      )}</text>`;
    })
    .join('');
}

function seriesPoints(
  series: Series,
  labels: string[],
  positions: number[],
  scale: Scale,
  plot: Plot,
): Point[] {
  const points: Point[] = [];
  series.values.forEach((value, index) => {
    const x = positions[index];
    if (value === null || x === undefined) {
      return;
    }
    points.push({ x, y: yPosition(value, scale, plot), label: labels[index] ?? '', value });
  });
  return points;
}

function pointTitle(label: string, name: string, value: number, lang?: string, showName = false): string {
  const valueText = formatNumber(value, { lang });
  const text = showName ? `${label} - ${name}: ${valueText}` : `${label}: ${valueText}`;
  return escapeHtml(text);
}

function renderLine(
  type: ChartBlock['type'],
  data: ChartData,
  scale: Scale,
  plot: Plot,
  lang?: string,
): string {
  const parts: string[] = [];
  const positions = xPositions(type, data.labels.length, plot);
  const multiple = data.series.length > 1;

  data.series.forEach((series, index) => {
    const stroke = color(index);
    const points = seriesPoints(series, data.labels, positions, scale, plot);
    if (points.length === 0) {
      return;
    }

    const path = points.map((point, pointIndex) => `${pointIndex === 0 ? 'M' : 'L'}${clean(point.x)} ${clean(point.y)}`).join(' ');

    if (type === 'area') {
      const baseline = yPosition(0, scale, plot);
      const area = `M${clean(points[0].x)} ${clean(baseline)} ${points
        .map((point) => `L${clean(point.x)} ${clean(point.y)}`)
        .join(' ')} L${clean(points[points.length - 1].x)} ${clean(baseline)} Z`;
      parts.push(`<path d="${area}" fill="${stroke}" fill-opacity="0.18"/>`);
    }

    parts.push(
      `<path d="${path}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
    );

    const visible = points.length <= MAX_VISIBLE_POINTS;
    for (const point of points) {
      const marker = visible ? `r="3" fill="${stroke}"` : 'r="6" fill="transparent"';
      parts.push(
        `<circle cx="${clean(point.x)}" cy="${clean(point.y)}" ${marker}><title>${pointTitle(
          point.label,
          series.name,
          point.value,
          lang,
          multiple,
        )}</title></circle>`,
      );
    }
  });

  return parts.join('');
}

function renderBars(data: ChartData, scale: Scale, plot: Plot, lang?: string): string {
  const count = data.labels.length;
  const band = plot.width / Math.max(1, count);
  const group = band * 0.7;
  const bar = group / Math.max(1, data.series.length);
  const zero = yPosition(0, scale, plot);
  const multiple = data.series.length > 1;
  const parts: string[] = [];

  data.series.forEach((series, seriesIndex) => {
    const fill = color(seriesIndex);
    series.values.forEach((value, index) => {
      if (value === null) {
        return;
      }
      const x = plot.left + band * index + (band - group) / 2 + bar * seriesIndex;
      const y = yPosition(value, scale, plot);
      const top = Math.min(y, zero);
      const height = Math.abs(zero - y);
      parts.push(
        `<rect x="${clean(x)}" y="${clean(top)}" width="${clean(bar)}" height="${clean(
          height,
        )}" rx="3" fill="${fill}"><title>${pointTitle(
          data.labels[index] ?? '',
          series.name,
          value,
          lang,
          multiple,
        )}</title></rect>`,
      );
    });
  });

  return parts.join('');
}

function pieSlices(data: ChartData): Slice[] {
  const series = data.series[0];
  if (series === undefined) {
    return [];
  }

  const slices = series.values.flatMap((value, index) => {
    if (value === null || value <= 0) {
      return [];
    }
    return [{ label: data.labels[index] ?? '', value }];
  });
  if (slices.length === 0) {
    return [];
  }

  let kept = slices;
  if (slices.length > MAX_PIE_SLICES) {
    kept = slices.slice(0, MAX_PIE_SLICES - 1);
    const other = slices.slice(MAX_PIE_SLICES - 1).reduce((sum, slice) => sum + slice.value, 0);
    kept.push({ label: 'Other', value: other });
  }

  return kept.map((slice, index) => ({ ...slice, color: color(index) }));
}

function pointOnCircle(cx: number, cy: number, radius: number, angle: number): { x: number; y: number } {
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
}

function donutSlice(cx: number, cy: number, outer: number, inner: number, start: number, end: number): string {
  const large = end - start > Math.PI ? 1 : 0;
  const outerStart = pointOnCircle(cx, cy, outer, start);
  const outerEnd = pointOnCircle(cx, cy, outer, end);
  const innerEnd = pointOnCircle(cx, cy, inner, end);
  const innerStart = pointOnCircle(cx, cy, inner, start);
  return `M${clean(outerStart.x)} ${clean(outerStart.y)} A${outer} ${outer} 0 ${large} 1 ${clean(
    outerEnd.x,
  )} ${clean(outerEnd.y)} L${clean(innerEnd.x)} ${clean(innerEnd.y)} A${inner} ${inner} 0 ${large} 0 ${clean(
    innerStart.x,
  )} ${clean(innerStart.y)} Z`;
}

function formatPercent(value: number, total: number): string {
  const percent = total === 0 ? 0 : (value / total) * 100;
  return `${Number(percent.toFixed(1))}%`;
}

function renderPieCenter(cx: number, cy: number, total: number, name: string, lang?: string): string {
  const parts = [
    `<text x="${clean(cx)}" y="${clean(cy)}" text-anchor="middle" fill="currentColor" font-size="22" font-weight="bold">${escapeHtml(
      formatNumber(total, { lang }),
    )}</text>`,
  ];
  if (name !== '') {
    parts.push(
      `<text x="${clean(cx)}" y="${clean(cy + 20)}" text-anchor="middle" fill="currentColor" opacity="0.6" font-size="12">${escapeHtml(
        name,
      )}</text>`,
    );
  }
  return parts.join('');
}

function renderLegendRight(slices: Slice[], total: number, width: number, height: number): string {
  const x = width * 0.5375;
  const right = width - PAD.right;
  const rowHeight = 24;
  const startY = height / 2 - ((slices.length - 1) * rowHeight) / 2;
  const parts = ['<g class="ax-pie-legend">'];

  slices.forEach((slice, index) => {
    const y = startY + index * rowHeight;
    parts.push(`<rect x="${x}" y="${clean(y - 9)}" width="12" height="12" rx="2" fill="${slice.color}"/>`);
    parts.push(`<text x="${x + 18}" y="${clean(y)}" fill="currentColor" font-size="${TICK_FONT_SIZE}">${escapeHtml(slice.label)}</text>`);
    parts.push(
      `<text x="${right}" y="${clean(y)}" text-anchor="end" fill="currentColor" font-size="${TICK_FONT_SIZE}">${escapeHtml(
        formatPercent(slice.value, total),
      )}</text>`,
    );
  });

  parts.push('</g>');
  return parts.join('');
}

function renderLegendBelow(slices: Slice[], total: number, width: number, height: number): string {
  const columns = 2;
  const colWidth = (width - PAD.left - PAD.right) / columns;
  const rowHeight = 22;
  const startY = height * 0.7;
  const parts = ['<g class="ax-pie-legend">'];

  slices.forEach((slice, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = PAD.left + column * colWidth;
    const y = startY + row * rowHeight;
    parts.push(`<rect x="${clean(x)}" y="${clean(y - 9)}" width="12" height="12" rx="2" fill="${slice.color}"/>`);
    parts.push(
      `<text x="${clean(x + 18)}" y="${clean(y)}" fill="currentColor" font-size="${TICK_FONT_SIZE}">${escapeHtml(
        slice.label,
      )}</text>`,
    );
    parts.push(
      `<text x="${clean(x + colWidth - 12)}" y="${clean(y)}" text-anchor="end" fill="currentColor" font-size="${TICK_FONT_SIZE}">${escapeHtml(
        formatPercent(slice.value, total),
      )}</text>`,
    );
  });

  parts.push('</g>');
  return parts.join('');
}

function renderPie(slices: Slice[], name: string, lang: string | undefined, width: number, height: number): string {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const compact = slices.length > 6 || width < 480;
  const cx = compact ? width / 2 : width * 0.297;
  const cy = compact ? height * 0.328 : height / 2;
  const outer = compact
    ? Math.min(width * 0.28, height * 0.256)
    : Math.min(width * 0.203, height * 0.361);
  const inner = outer * 0.56;
  const parts: string[] = [];

  if (slices.length === 1) {
    const slice = slices[0];
    parts.push(
      `<circle cx="${clean(cx)}" cy="${clean(cy)}" r="${clean((outer + inner) / 2)}" fill="none" stroke="${
        slice.color
      }" stroke-width="${clean(outer - inner)}"><title>${escapeHtml(
        `${slice.label}: ${formatNumber(slice.value, { lang })}`,
      )}</title></circle>`,
    );
  } else {
    let angle = -Math.PI / 2;
    for (const slice of slices) {
      const end = angle + (slice.value / total) * Math.PI * 2;
      parts.push(
        `<path d="${donutSlice(cx, cy, outer, inner, angle, end)}" fill="${slice.color}"><title>${escapeHtml(
          `${slice.label}: ${formatNumber(slice.value, { lang })}`,
        )}</title></path>`,
      );
      angle = end;
    }
  }

  parts.push(renderPieCenter(cx, cy, total, name, lang));
  parts.push(
    compact ? renderLegendBelow(slices, total, width, height) : renderLegendRight(slices, total, width, height),
  );
  return parts.join('');
}

function figure(width: number, height: number, label: string, caption: string, body: string): string {
  return `<figure class="ax-chart">${caption}<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(
    label,
  )}">${body}</svg></figure>`;
}

function emptyFigure(width: number, height: number, label: string, caption: string): string {
  const cx = width / 2;
  const cy = height / 2;
  return figure(
    width,
    height,
    label,
    caption,
    `<text x="${clean(cx)}" y="${clean(cy)}" text-anchor="middle" fill="currentColor" font-size="14">No data</text>`,
  );
}

function domain(values: number[], includeZero: boolean): { min: number; max: number } {
  let min = values[0];
  let max = values[0];
  for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (includeZero) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  return { min, max };
}

export function renderChart(block: ChartBlock, table: TableBlock, opts: ChartOptions = {}): string {
  const lang = opts.lang;
  const width = Math.max(120, Math.round(opts.width ?? WIDTH));
  const height = Math.max(120, Math.round(opts.height ?? HEIGHT));
  const data = readData(block, table);
  const title = block.title ?? '';
  const label = title || `${block.type} chart`;
  const caption = title === '' ? '' : `<figcaption>${escapeHtml(title)}</figcaption>`;

  if (block.type === 'pie') {
    const slices = pieSlices(data);
    if (slices.length === 0) {
      return emptyFigure(width, height, label, caption);
    }
    return figure(width, height, label, caption, renderPie(slices, block.y[0] ?? '', lang, width, height));
  }

  const values = data.series.flatMap((series) =>
    series.values.filter((value): value is number => value !== null),
  );
  if (values.length === 0) {
    return emptyFigure(width, height, label, caption);
  }

  const range = domain(values, block.type === 'area' || block.type === 'bar');
  const scale = niceScale(range.min, range.max);
  const labels = tickLabels(scale, lang);
  const widest = labels.reduce((max, text) => Math.max(max, Array.from(text).length), 1);
  const left = Math.max(PAD.left, Math.ceil(widest * 7.5) + 16);
  const legend = data.series.length > 1 ? renderLegend(data.series, left, width) : { svg: '', height: 0 };
  const top = PAD.top + legend.height;
  const plot: Plot = {
    left,
    top,
    width: width - left - PAD.right,
    height: height - top - PAD.bottom,
  };
  const maxLabels = Math.max(2, Math.min(MAX_LABELS, Math.floor(plot.width / 64)));
  const positions = xPositions(block.type, data.labels.length, plot);
  const body =
    block.type === 'bar'
      ? renderBars(data, scale, plot, lang)
      : renderLine(block.type, data, scale, plot, lang);

  return figure(
    width,
    height,
    label,
    caption,
    `${legend.svg}${renderAxes(scale, plot, labels)}${body}${renderXLabels(data.labels, positions, plot, maxLabels)}`,
  );
}
