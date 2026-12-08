export const THEMES = ['paper', 'ink', 'studio', 'sage', 'mono', 'dusk'] as const;
export type ThemeId = (typeof THEMES)[number];

export const CALCS = [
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
] as const;
export type CalcName = (typeof CALCS)[number];

export type Cell = string | number | null;

export type ListItem = string | { text: string; items: string[] };

export interface Doc {
  v: 1;
  title: string;
  subtitle?: string;
  lang?: string;
  theme?: ThemeId;
  view?: 'page' | 'deck';
  meta?: { author?: string; date?: string; source?: string };
  sections: Section[];
  assets?: Record<string, string>;
}

export interface Section {
  id: string;
  heading?: string;
  layout?: 'auto' | 'stack' | 'split' | 'grid' | 'hero';
  blocks: Block[];
  notes?: string;
}

export type Block =
  | { t: 'p'; text: string; id?: string }
  | { t: 'h'; text: string; level?: 3 | 4; id?: string }
  | { t: 'list'; items: ListItem[]; ordered?: boolean; id?: string }
  | { t: 'quote'; text: string; cite?: string; id?: string }
  | { t: 'callout'; text: string; tone?: 'info' | 'tip' | 'warn'; id?: string }
  | { t: 'code'; text: string; lang?: string; id?: string }
  | { t: 'img'; src: string; alt?: string; caption?: string; id?: string }
  | { t: 'table'; id: string; cols: string[]; rows: Cell[][]; caption?: string }
  | {
      t: 'chart';
      type: 'line' | 'area' | 'bar' | 'pie';
      from: string;
      x: string;
      y: string[];
      title?: string;
      id?: string;
    }
  | {
      t: 'stat';
      label: string;
      from?: string;
      col?: string;
      calc?: CalcName;
      value?: string | number;
      unit?: string;
      digits?: number;
      sign?: boolean;
      id?: string;
    }
  | { t: 'diagram'; text: string; id?: string }
  | { t: 'divider'; id?: string };

export type TableBlock = Extract<Block, { t: 'table' }>;
export type ChartBlock = Extract<Block, { t: 'chart' }>;
export type StatBlock = Extract<Block, { t: 'stat' }>;

export interface Issue {
  path: string;
  message: string;
}

const BLOCK_TYPES = new Set([
  'p',
  'h',
  'list',
  'quote',
  'callout',
  'code',
  'img',
  'table',
  'chart',
  'stat',
  'diagram',
  'divider',
]);

const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTheme(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

function isCalc(value: unknown): value is CalcName {
  return typeof value === 'string' && (CALCS as readonly string[]).includes(value);
}

function colsOf(table: Record<string, unknown>): string[] {
  return Array.isArray(table.cols) ? table.cols.filter((col): col is string => typeof col === 'string') : [];
}

export function validate(doc: unknown): Issue[] {
  const issues: Issue[] = [];

  if (!isObject(doc)) {
    return [{ path: '', message: 'Document must be an object' }];
  }

  if (doc.v !== 1) {
    issues.push({ path: '/v', message: 'v must be 1' });
  }
  if (typeof doc.title !== 'string' || doc.title.trim() === '') {
    issues.push({ path: '/title', message: 'title must be a non-empty string' });
  }
  if (doc.theme !== undefined && !isTheme(doc.theme)) {
    issues.push({ path: '/theme', message: 'theme must be paper, ink, studio, sage, mono, or dusk' });
  }
  if (doc.view !== undefined && doc.view !== 'page' && doc.view !== 'deck') {
    issues.push({ path: '/view', message: 'view must be page or deck' });
  }
  if (!Array.isArray(doc.sections)) {
    return [...issues, { path: '/sections', message: 'sections must be an array' }];
  }

  const sections = doc.sections;
  const sectionIds = new Set<string>();
  const tables = new Map<string, Record<string, unknown>>();

  sections.forEach((section, sectionIndex) => {
    const sectionPath = `/sections/${sectionIndex}`;

    if (!isObject(section)) {
      issues.push({ path: sectionPath, message: 'Section must be an object' });
      return;
    }

    if (typeof section.id === 'string' && section.id !== '') {
      if (sectionIds.has(section.id)) {
        issues.push({ path: `${sectionPath}/id`, message: 'Section ids must be unique' });
      } else {
        sectionIds.add(section.id);
      }
    }

    if (!Array.isArray(section.blocks)) {
      issues.push({ path: `${sectionPath}/blocks`, message: 'Section blocks must be an array' });
      return;
    }

    section.blocks.forEach((block, blockIndex) => {
      if (!isObject(block)) {
        return;
      }
      if (block.t !== 'table') {
        return;
      }
      if (typeof block.id === 'string' && block.id !== '') {
        if (tables.has(block.id)) {
          issues.push({ path: `${sectionPath}/blocks/${blockIndex}/id`, message: 'Table ids must be unique' });
        } else {
          tables.set(block.id, block);
        }
      }
    });
  });

  sections.forEach((section, sectionIndex) => {
    if (!isObject(section) || !Array.isArray(section.blocks)) {
      return;
    }

    const sectionPath = `/sections/${sectionIndex}`;

    section.blocks.forEach((block, blockIndex) => {
      const blockPath = `${sectionPath}/blocks/${blockIndex}`;

      if (!isObject(block)) {
        issues.push({ path: blockPath, message: 'Block must be an object' });
        return;
      }

      if (typeof block.t !== 'string' || !BLOCK_TYPES.has(block.t)) {
        issues.push({ path: `${blockPath}/t`, message: 'Unknown block type' });
        return;
      }

      switch (block.t) {
        case 'img': {
          const src = block.src;
          const allowed =
            typeof src === 'string' &&
            (src.startsWith('data:') || src.startsWith('asset:') || src.startsWith('https:'));
          if (!allowed) {
            issues.push({ path: `${blockPath}/src`, message: 'img.src must start with data:, asset:, or https:' });
            break;
          }
          if (src.startsWith('asset:')) {
            const name = src.slice('asset:'.length);
            const assets = isObject(doc.assets) ? doc.assets : {};
            if (!Object.prototype.hasOwnProperty.call(assets, name)) {
              issues.push({ path: `${blockPath}/src`, message: `Missing asset: ${name}` });
            }
          }
          break;
        }

        case 'table': {
          if (!Array.isArray(block.cols)) {
            issues.push({ path: `${blockPath}/cols`, message: 'table.cols must be an array' });
            break;
          }
          if (!Array.isArray(block.rows)) {
            issues.push({ path: `${blockPath}/rows`, message: 'table.rows must be an array' });
            break;
          }
          const cols = block.cols;
          block.rows.forEach((row, rowIndex) => {
            if (!Array.isArray(row) || row.length !== cols.length) {
              issues.push({
                path: `${blockPath}/rows/${rowIndex}`,
                message: 'Each row must have the same length as cols',
              });
            }
          });
          break;
        }

        case 'chart': {
          const from = block.from;
          const table = typeof from === 'string' ? tables.get(from) : undefined;
          if (!table) {
            issues.push({ path: `${blockPath}/from`, message: 'chart.from must reference an existing table' });
            break;
          }
          const cols = colsOf(table);
          if (typeof block.x !== 'string' || !cols.includes(block.x)) {
            issues.push({ path: `${blockPath}/x`, message: 'chart.x must be a column of the referenced table' });
          }
          if (!Array.isArray(block.y)) {
            issues.push({ path: `${blockPath}/y`, message: 'chart.y must be an array' });
          } else {
            block.y.forEach((value, index) => {
              if (typeof value !== 'string' || !cols.includes(value)) {
                issues.push({
                  path: `${blockPath}/y/${index}`,
                  message: 'Every chart.y value must be a column of the referenced table',
                });
              }
            });
          }
          break;
        }

        case 'list': {
          if (!Array.isArray(block.items)) {
            issues.push({ path: `${blockPath}/items`, message: 'list.items must be an array' });
            break;
          }
          block.items.forEach((item, itemIndex) => {
            if (typeof item === 'string') {
              return;
            }
            if (!isObject(item) || typeof item.text !== 'string' || !Array.isArray(item.items)) {
              issues.push({
                path: `${blockPath}/items/${itemIndex}`,
                message: 'list item must be a string or { text, items }',
              });
              return;
            }
            item.items.forEach((nested, nestedIndex) => {
              if (typeof nested !== 'string') {
                issues.push({
                  path: `${blockPath}/items/${itemIndex}/items/${nestedIndex}`,
                  message: 'nested list item must be a string',
                });
              }
            });
          });
          break;
        }

        case 'stat': {
          const calc = block.calc;
          if (calc !== undefined && !isCalc(calc)) {
            issues.push({ path: `${blockPath}/calc`, message: 'calc must be a known calc name' });
          }
          if (block.sign !== undefined && typeof block.sign !== 'boolean') {
            issues.push({ path: `${blockPath}/sign`, message: 'stat.sign must be a boolean' });
          }

          const hasValue = block.value !== undefined;
          if (hasValue) {
            if (typeof block.value !== 'string' && typeof block.value !== 'number') {
              issues.push({ path: `${blockPath}/value`, message: 'stat.value must be a string or number' });
            }
            break;
          }

          const from = block.from;
          if (typeof from !== 'string' || typeof block.col !== 'string' || !isCalc(calc)) {
            issues.push({
              path: blockPath,
              message: 'stat needs value or from, col, and calc',
            });
          }

          if (typeof from === 'string') {
            const table = tables.get(from);
            if (!table) {
              issues.push({ path: `${blockPath}/from`, message: 'stat.from must reference an existing table' });
            } else if (typeof block.col === 'string' && !colsOf(table).includes(block.col)) {
              issues.push({
                path: `${blockPath}/col`,
                message: 'stat.col must be a column of the referenced table',
              });
            }
          }
          break;
        }

        default:
          break;
      }
    });
  });

  return issues;
}

function coerceCell(cell: Cell): Cell {
  if (typeof cell !== 'string') {
    return cell;
  }
  const trimmed = cell.trim();
  if (trimmed === '') {
    return null;
  }
  if (NUMERIC.test(trimmed)) {
    const value = Number(trimmed);
    if (Number.isFinite(value)) {
      return value;
    }
  }
  return cell;
}

export function normalize(doc: Doc): Doc {
  const next = structuredClone(doc);
  next.theme = next.theme ?? 'paper';
  next.view = next.view ?? 'page';

  let sectionIndex = 0;
  let tableIndex = 0;

  next.sections = next.sections.map((section) => {
    sectionIndex += 1;
    const id = typeof section.id === 'string' && section.id !== '' ? section.id : `s${sectionIndex}`;
    const blocks = section.blocks.map((block) => {
      if (block.t !== 'table') {
        return block;
      }
      tableIndex += 1;
      return {
        ...block,
        id: typeof block.id === 'string' && block.id !== '' ? block.id : `t${tableIndex}`,
        rows: block.rows.map((row) => row.map(coerceCell)),
      };
    });
    return { ...section, id, blocks };
  });

  return next;
}
