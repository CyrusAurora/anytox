import type { CalcName, Doc, StatBlock, TableBlock } from './schema.js';

export interface FormatNumberOptions {
  digits?: number;
  lang?: string;
}

export function numericColumn(table: TableBlock, col: string): number[] {
  const index = table.cols.indexOf(col);
  if (index === -1) {
    return [];
  }

  const values: number[] = [];
  for (const row of table.rows) {
    const cell = row[index];
    if (typeof cell === 'number' && Number.isFinite(cell)) {
      values.push(cell);
    }
  }
  return values;
}

export function runCalc(name: CalcName, values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  switch (name) {
    case 'first':
      return values[0];
    case 'last':
      return values[values.length - 1];
    case 'min': {
      let min = values[0];
      for (const value of values) {
        if (value < min) {
          min = value;
        }
      }
      return min;
    }
    case 'max': {
      let max = values[0];
      for (const value of values) {
        if (value > max) {
          max = value;
        }
      }
      return max;
    }
    case 'sum': {
      let sum = 0;
      for (const value of values) {
        sum += value;
      }
      return sum;
    }
    case 'mean': {
      let sum = 0;
      for (const value of values) {
        sum += value;
      }
      return sum / values.length;
    }
    case 'median': {
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
    }
    case 'count':
      return values.length;
    case 'change':
      return values[values.length - 1] - values[0];
    case 'pct_change': {
      const first = values[0];
      if (first === 0) {
        return null;
      }
      return ((values[values.length - 1] - first) / Math.abs(first)) * 100;
    }
    case 'mean_diff': {
      if (values.length < 2) {
        return null;
      }
      let total = 0;
      for (let index = 1; index < values.length; index += 1) {
        total += values[index] - values[index - 1];
      }
      return total / (values.length - 1);
    }
    default:
      return null;
  }
}

export function formatNumber(value: number, options: FormatNumberOptions = {}): string {
  const digits = options.digits ?? (Number.isInteger(value) ? 0 : 2);

  try {
    return new Intl.NumberFormat(options.lang, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return value.toFixed(digits);
  }
}

function findTable(doc: Doc, id: string): TableBlock | undefined {
  for (const section of doc.sections) {
    for (const block of section.blocks) {
      if (block.t === 'table' && block.id === id) {
        return block;
      }
    }
  }
  return undefined;
}

function defaultDigits(values: number[], result: number): number {
  return values.every((value) => Number.isInteger(value)) && Number.isInteger(result) ? 0 : 2;
}

export function resolveStat(doc: Doc, stat: StatBlock): { text: string; value: number | null } {
  if (stat.value !== undefined) {
    if (typeof stat.value === 'number') {
      const text = formatNumber(stat.value, { digits: stat.digits, lang: doc.lang });
      const prefix = stat.sign === true && stat.value > 0 ? '+' : '';
      return { text: `${prefix}${text}${stat.unit ?? ''}`, value: stat.value };
    }
    return { text: `${stat.value}${stat.unit ?? ''}`, value: null };
  }

  if (typeof stat.from !== 'string' || typeof stat.col !== 'string' || stat.calc === undefined) {
    return { text: '', value: null };
  }

  const table = findTable(doc, stat.from);
  if (!table) {
    return { text: '', value: null };
  }

  const values = numericColumn(table, stat.col);
  const value = runCalc(stat.calc, values);
  if (value === null) {
    return { text: '', value: null };
  }

  const digits = stat.digits ?? defaultDigits(values, value);
  const text = formatNumber(value, { digits, lang: doc.lang });
  const prefix = stat.sign === true && value > 0 ? '+' : '';
  return { text: `${prefix}${text}${stat.unit ?? ''}`, value };
}
