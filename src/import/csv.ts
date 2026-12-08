import { numericColumn, runCalc } from '../calc.js';
import { normalize } from '../schema.js';
import type { Block, Cell, ChartBlock, Doc, Section, StatBlock, TableBlock } from '../schema.js';

export interface CsvOptions {
  name?: string;
}

const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const META_HEADER = /(^|[^a-z])(year|month|date|time|id)([^a-z]|$)/i;
const META_HEADER_CJK = /年|月|日期|时间|序号/;
const DATE_LIKE =
  /^(?:\d{4}[-/]\d{1,2}(?:[-/]\d{1,2})?|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}\s*q[1-4]|\d{4}年(?:\d{1,2}月)?|\d{1,2}月|q[1-4](?:\s+\d{4})?)$/i;
const MONTH_LIKE = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*$/i;

function countDelimiter(line: string, delimiter: string): number {
  let count = 0;
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      count += 1;
    }
  }
  return count;
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  let best = ',';
  let bestCount = 0;
  for (const delimiter of [',', '\t', ';']) {
    const count = countDelimiter(firstLine, delimiter);
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(source);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let hasField = false;
  let index = 0;

  while (index < source.length) {
    const char = source[index];

    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        quoted = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }

    if (char === '"') {
      quoted = true;
      hasField = true;
      index += 1;
      continue;
    }

    if (char === delimiter) {
      row.push(field);
      field = '';
      hasField = true;
      index += 1;
      continue;
    }

    if (char === '\r' || char === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      hasField = false;
      if (char === '\r' && source[index + 1] === '\n') {
        index += 2;
      } else {
        index += 1;
      }
      continue;
    }

    field += char;
    hasField = true;
    index += 1;
  }

  if (hasField || field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function stripComments(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let index = 0;
  while (index < lines.length && lines[index].trimStart().startsWith('#')) {
    index += 1;
  }
  return lines.slice(index).join('\n');
}

function titleFromName(name?: string): string | undefined {
  if (!name) {
    return undefined;
  }
  const base = (name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]*$/, '').trim();
  if (base === '') {
    return undefined;
  }
  const spaced = base.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function isMetaHeader(header: string): boolean {
  return META_HEADER.test(header) || META_HEADER_CJK.test(header);
}

function numericValue(value: string): number | undefined {
  const trimmed = value.trim();
  if (trimmed === '') {
    return undefined;
  }
  const cleaned = trimmed.replace(/,/g, '').replace(/%$/, '');
  if (!NUMERIC.test(cleaned)) {
    return undefined;
  }
  return Number(cleaned);
}

function isNumericColumn(rows: string[][], index: number): boolean {
  let seen = false;
  for (const row of rows) {
    const value = row[index]?.trim() ?? '';
    if (value === '') {
      continue;
    }
    if (numericValue(value) === undefined) {
      return false;
    }
    seen = true;
  }
  return seen;
}

function buildTable(cols: string[], rows: string[][], id: string): TableBlock {
  const numeric = cols.map((_col, index) => isNumericColumn(rows, index));
  const cells: Cell[][] = rows.map((row) =>
    cols.map((_col, index) => {
      const value = row[index] ?? '';
      if (!numeric[index]) {
        return value;
      }
      return numericValue(value) ?? null;
    }),
  );
  return { t: 'table', id, cols, rows: cells };
}

function isTemporalColumn(table: TableBlock): boolean {
  const values = table.rows.map((row) => row[0] ?? null);
  if (values.length === 0) {
    return false;
  }
  return values.every((value) => {
    if (typeof value === 'number') {
      return true;
    }
    if (typeof value !== 'string') {
      return false;
    }
    const trimmed = value.trim();
    return DATE_LIKE.test(trimmed) || MONTH_LIKE.test(trimmed);
  });
}

function numericColumns(table: TableBlock): number[] {
  const indices: number[] = [];
  for (let index = 0; index < table.cols.length; index += 1) {
    let seen = false;
    let numeric = true;
    for (const row of table.rows) {
      const value = row[index];
      if (value === null || value === '') {
        continue;
      }
      if (typeof value !== 'number') {
        numeric = false;
        break;
      }
      seen = true;
    }
    if (numeric && seen) {
      indices.push(index);
    }
  }
  return indices;
}

function maxAbs(table: TableBlock, index: number): number {
  let max = 0;
  for (const row of table.rows) {
    const value = row[index];
    if (typeof value === 'number' && Number.isFinite(value)) {
      max = Math.max(max, Math.abs(value));
    }
  }
  return max;
}

function comparableScale(table: TableBlock, main: number, index: number): boolean {
  const mainMax = maxAbs(table, main);
  const valueMax = maxAbs(table, index);
  if (mainMax === 0) {
    return valueMax === 0;
  }
  const ratio = valueMax / mainMax;
  return ratio >= 0.1 && ratio <= 10;
}

function chartFor(table: TableBlock): ChartBlock | undefined {
  const candidates = numericColumns(table).filter((index) => index !== 0);
  if (candidates.length === 0) {
    return undefined;
  }
  const main = candidates[0];
  const indices = candidates.filter((index) => comparableScale(table, main, index));
  const type = isTemporalColumn(table) ? 'line' : table.rows.length <= 30 ? 'bar' : 'line';
  return {
    t: 'chart',
    type,
    from: table.id,
    x: table.cols[0],
    y: indices.slice(0, 3).map((index) => table.cols[index]),
  };
}

function detectLang(value: string): 'zh-CN' | 'en' {
  const han = value.match(/\p{Script=Han}/gu)?.length ?? 0;
  const letters = value.match(/\p{L}/gu)?.length ?? 0;
  return letters > 0 && han / letters > 0.2 ? 'zh-CN' : 'en';
}

function firstValueLabel(col: string, xText: string, lang: 'zh-CN' | 'en'): string {
  if (xText === '') {
    return lang === 'zh-CN' ? `最早${col}` : `First ${col}`;
  }
  if (lang === 'zh-CN') {
    const year = xText.replace(/\s*年$/, '');
    return /^\d{4}$/.test(year) ? `${year} 年${col}` : `${xText}${col}`;
  }
  return `${xText} ${col}`;
}

function peakStat(table: TableBlock, col: string, xText: string, lang: 'zh-CN' | 'en'): StatBlock {
  const values = numericColumn(table, col);
  const last = runCalc('last', values);
  const max = runCalc('max', values);
  if (last !== null && max !== null && max === last) {
    return {
      t: 'stat',
      label: firstValueLabel(col, xText, lang),
      from: table.id,
      col,
      calc: 'first',
    };
  }
  return {
    t: 'stat',
    label: lang === 'zh-CN' ? `最高${col}` : `Peak ${col}`,
    from: table.id,
    col,
    calc: 'max',
  };
}

function statsFor(table: TableBlock, lang: 'zh-CN' | 'en', xCol?: string): Block[] {
  const xIndex = xCol === undefined ? -1 : table.cols.indexOf(xCol);
  const numeric = numericColumns(table);
  let main = -1;
  for (let index = 0; index < table.cols.length; index += 1) {
    if (index === xIndex || isMetaHeader(table.cols[index])) {
      continue;
    }
    if (numeric.includes(index)) {
      main = index;
      break;
    }
  }
  if (main === -1) {
    return [];
  }

  const col = table.cols[main];
  const firstX = xIndex >= 0 ? table.rows[0]?.[xIndex] : null;
  const xText =
    typeof firstX === 'number' ? String(firstX) : typeof firstX === 'string' ? firstX.trim() : '';

  if (lang === 'zh-CN') {
    const stats: Block[] = [
      { t: 'stat', label: `最新${col}`, from: table.id, col, calc: 'last' },
      {
        t: 'stat',
        label: xText === '' ? '变化' : `较${xText}变化`,
        from: table.id,
        col,
        calc: 'change',
        sign: true,
      },
      {
        t: 'stat',
        label: xText === '' ? '变化率' : `较${xText}变化率`,
        from: table.id,
        col,
        calc: 'pct_change',
        unit: '%',
        sign: true,
      },
      peakStat(table, col, xText, lang),
    ];
    return stats.slice(0, 4);
  }

  const stats: Block[] = [
    { t: 'stat', label: `Latest ${col}`, from: table.id, col, calc: 'last' },
    {
      t: 'stat',
      label: xText === '' ? 'Change' : `Change since ${xText}`,
      from: table.id,
      col,
      calc: 'change',
      sign: true,
    },
    {
      t: 'stat',
      label: xText === '' ? '% change' : `% change since ${xText}`,
      from: table.id,
      col,
      calc: 'pct_change',
      unit: '%',
      sign: true,
    },
    peakStat(table, col, xText, lang),
  ];
  return stats.slice(0, 4);
}

export function importCsv(text: string, opts: CsvOptions = {}): Doc {
  const rows = parseCsv(stripComments(text));
  const cols = (rows[0] ?? []).map((cell) => cell.trim());
  const dataRows = rows
    .slice(1)
    .filter((row) => row.some((cell) => cell.trim() !== ''))
    .map((row) => cols.map((_col, index) => row[index] ?? ''));

  const table = buildTable(cols, dataRows, 't1');
  const title = titleFromName(opts.name) ?? 'Data';
  const lang = detectLang(`${cols.join(' ')}\n${title}`);
  const chart = chartFor(table);
  const blocks: Block[] = [...statsFor(table, lang, chart?.x)];
  if (chart) {
    blocks.push(chart);
  }
  blocks.push(table);

  const section: Section = { id: '', heading: 'Overview', blocks };

  return normalize({ v: 1, title, lang, sections: [section] });
}
