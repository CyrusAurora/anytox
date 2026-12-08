import { marked } from 'marked';
import type { Token, Tokens } from 'marked';
import { inlineToText } from '../inline.js';
import { CALCS, normalize, THEMES } from '../schema.js';
import type {
  Block,
  CalcName,
  Cell,
  ChartBlock,
  Doc,
  ListItem,
  Section,
  TableBlock,
  ThemeId,
} from '../schema.js';

export interface MarkdownOptions {
  name?: string;
}

const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

const ALERT_TONES: Record<string, 'info' | 'tip' | 'warn'> = {
  NOTE: 'info',
  TIP: 'tip',
  WARNING: 'warn',
  IMPORTANT: 'info',
  CAUTION: 'warn',
};

const NOTES = /<!--\s*notes:\s*([\s\S]*?)\s*-->/i;

const CITE_PREFIX = /^(?:—|--\s+|―\s+)/;

const STAT_ITEM_INSIDE = /^\*\*(.+?)\s*[:：]\*\*\s*(.+)$/;
const STAT_ITEM_OUTSIDE = /^\*\*(.+?)\*\*\s*[:：]\s*(.+)$/;
const STAT_VALUE =
  /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:\s*(?:%|万|亿|[A-Za-z]{1,6}))?$/;
const STAT_FORMULA = /^=\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*)\)(\s?[^\s()]{1,8})?\s*$/;

const CALC_NAMES = new Set<string>(CALCS);

interface FrontMatter {
  data: Record<string, string>;
  body: string;
}

function parseFrontMatter(markdown: string): FrontMatter {
  const text = markdown.replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') {
    return { data: {}, body: text };
  }

  let end = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === '---') {
      end = index;
      break;
    }
  }
  if (end === -1) {
    return { data: {}, body: text };
  }

  const data: Record<string, string> = {};
  for (let index = 1; index < end; index += 1) {
    const line = lines[index].trim();
    const match = line.length > 2000 ? null : /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!match) {
      continue;
    }
    const value = match[2].trim().replace(/^(['"])([\s\S]*)\1$/, '$2');
    if (value !== '') {
      data[match[1].toLowerCase()] = value;
    }
  }

  return { data, body: lines.slice(end + 1).join('\n') };
}

function replaceUntilStable(value: string, pattern: RegExp, replacement: string): string {
  let current = value;
  for (let pass = 0; pass < 5; pass += 1) {
    const next = current.replace(pattern, replacement);
    if (next === current) {
      break;
    }
    current = next;
  }
  return current;
}

function stripInlineHtml(value: string): string {
  const withoutComments = replaceUntilStable(value, /<!--[\s\S]*?-->/g, '');
  const withBreaks = withoutComments.replace(/<br\s*\/?>/gi, '\n');
  return replaceUntilStable(withBreaks, /<\/?[A-Za-z][^>]*>/g, '').trim();
}

function plainText(value: string): string {
  return inlineToText(stripInlineHtml(value)).trim();
}

function isBlankToken(token: Token): boolean {
  return token.type === 'space' || token.type === 'def';
}

function firstTextLine(body: string): string | undefined {
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    return inlineToText(
      trimmed
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/^\d+\.\s+/, ''),
    );
  }
  return undefined;
}

function baseName(name?: string): string | undefined {
  if (!name) {
    return undefined;
  }
  const base = name.split(/[\\/]/).pop() ?? name;
  const withoutExtension = base.replace(/\.[^.]+$/, '').trim();
  return withoutExtension === '' ? undefined : withoutExtension;
}

function detectLang(value: string): 'zh-CN' | 'en' {
  const han = value.match(/\p{Script=Han}/gu)?.length ?? 0;
  const letters = value.match(/\p{L}/gu)?.length ?? 0;
  return letters > 0 && han / letters > 0.2 ? 'zh-CN' : 'en';
}

function takeNotes(value: string): { notes?: string; rest: string } {
  const match = NOTES.exec(value);
  if (!match) {
    return { rest: value };
  }
  return { notes: match[1].trim(), rest: value.replace(NOTES, '').trim() };
}

function addNotes(section: Section, notes: string): void {
  if (notes === '') {
    return;
  }
  section.notes = section.notes ? `${section.notes}\n${notes}` : notes;
}

function textFromTokens(tokens: Token[] | undefined): string {
  if (!tokens) {
    return '';
  }
  const parts: string[] = [];
  for (const token of tokens) {
    if (token.type === 'list') {
      continue;
    }
    const withText = token as { text?: unknown; raw?: unknown };
    if (typeof withText.text === 'string') {
      parts.push(withText.text);
    } else if (typeof withText.raw === 'string') {
      parts.push(withText.raw);
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function collectNested(list: Tokens.List, target: string[]): void {
  for (const item of list.items) {
    const label = textFromTokens(item.tokens);
    if (label !== '') {
      target.push(label);
    }
    for (const child of item.tokens) {
      if (child.type === 'list') {
        collectNested(child as Tokens.List, target);
      }
    }
  }
}

interface StatItem {
  label: string;
  value?: string;
  formula?: { name: string; arg: string };
  unit?: string;
}

interface FormulaReference {
  from: string;
  col: string;
  calc: CalcName;
}

type FormulaResolver = (index: number, formula: { name: string; arg: string }) => FormulaReference | undefined;

function statItem(text: string): StatItem | undefined {
  const match = STAT_ITEM_INSIDE.exec(text) ?? STAT_ITEM_OUTSIDE.exec(text);
  if (!match) {
    return undefined;
  }
  const label = plainText(match[1]);
  const value = match[2].trim();
  if (label === '') {
    return undefined;
  }
  if (value.startsWith('=')) {
    const formula = STAT_FORMULA.exec(value);
    if (!formula) {
      return undefined;
    }
    const unit = formula[3];
    return unit === undefined
      ? { label, formula: { name: formula[1], arg: formula[2] } }
      : { label, formula: { name: formula[1], arg: formula[2] }, unit };
  }
  if (!STAT_VALUE.test(value)) {
    return undefined;
  }
  return { label, value };
}

function statBlocks(list: Tokens.List, index: number, resolve: FormulaResolver): Block[] | undefined {
  const blocks: Block[] = [];
  for (const item of list.items) {
    if (item.tokens.some((token) => token.type === 'list')) {
      return undefined;
    }
    const stat = statItem(textFromTokens(item.tokens));
    if (!stat) {
      return undefined;
    }
    if (stat.value !== undefined) {
      blocks.push({ t: 'stat', label: stat.label, value: stat.value });
      continue;
    }
    const formula = stat.formula ? resolve(index, stat.formula) : undefined;
    if (!formula) {
      return undefined;
    }
    blocks.push(
      stat.unit === undefined
        ? { t: 'stat', label: stat.label, ...formula }
        : { t: 'stat', label: stat.label, ...formula, unit: stat.unit },
    );
  }
  return blocks.length > 0 ? blocks : undefined;
}

function flattenList(list: Tokens.List): ListItem[] {
  const items: ListItem[] = [];

  for (const item of list.items) {
    const label = textFromTokens(item.tokens);
    const nested: string[] = [];
    for (const child of item.tokens) {
      if (child.type === 'list') {
        collectNested(child as Tokens.List, nested);
      }
    }
    if (label === '') {
      items.push(...nested);
    } else if (nested.length > 0) {
      items.push({ text: label, items: nested });
    } else {
      items.push(label);
    }
  }

  return items;
}

function isImageOnlyParagraph(token: Tokens.Paragraph): Tokens.Image | undefined {
  const meaningful = token.tokens.filter(
    (child) => !(child.type === 'text' && (child as Tokens.Text).text.trim() === ''),
  );
  if (meaningful.length === 1 && meaningful[0].type === 'image') {
    return meaningful[0] as Tokens.Image;
  }
  return undefined;
}

function paragraphBlock(token: Tokens.Paragraph): Block {
  const image = isImageOnlyParagraph(token);
  if (image) {
    return {
      t: 'img',
      src: image.href,
      ...(image.text.trim() === '' ? {} : { alt: inlineToText(image.text).trim() }),
      ...(image.title ? { caption: image.title } : {}),
    };
  }
  return { t: 'p', text: stripInlineHtml(token.raw ?? token.text) };
}

function splitCite(text: string): { text: string; cite?: string } {
  const lines = text.split(/\r?\n/);
  const last = lines[lines.length - 1]?.trim() ?? '';
  const match = CITE_PREFIX.exec(last);
  if (!match) {
    return { text };
  }
  const cite = last.slice(match[0].length).trim();
  const rest = lines.slice(0, -1).join('\n').trim();
  return { text: rest, ...(cite === '' ? {} : { cite }) };
}

function blockquoteBlock(token: Tokens.Blockquote): Block {
  const text = token.text.trim();
  const match = /^\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]\s*\n?([\s\S]*)$/i.exec(text);
  if (match) {
    return {
      t: 'callout',
      text: match[2].trim(),
      tone: ALERT_TONES[match[1].toUpperCase()] ?? 'info',
    };
  }
  return { t: 'quote', ...splitCite(text) };
}

function codeBlock(token: Tokens.Code): Block {
  const rawLang = token.lang?.trim();
  const lang = rawLang?.toLowerCase();
  const firstLine = token.text.split('\n')[0]?.trim() ?? '';
  const diagram = lang === 'flow' || lang === 'mermaid';
  const header = /^(graph|flowchart|flow)\b/i.test(firstLine);

  if (diagram && header) {
    const text = token.text.replace(/^(graph|flowchart)\b/i, 'flow');
    return { t: 'diagram', text };
  }

  return { t: 'code', text: token.text, ...(rawLang ? { lang: rawLang } : {}) };
}

function numericCell(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  const cleaned = trimmed.replace(/,/g, '').replace(/%$/, '');
  if (!NUMERIC.test(cleaned)) {
    return undefined;
  }
  return Number(cleaned);
}

interface ParsedColumn {
  cells: Cell[];
  percent: boolean;
}

function parseColumn(values: string[]): ParsedColumn {
  if (values.some((value) => value.trim() === '')) {
    return { cells: values, percent: false };
  }
  const parsed = values.map(numericCell);
  if (parsed.some((value) => typeof value !== 'number')) {
    return { cells: values, percent: false };
  }
  return {
    cells: parsed as number[],
    percent: values.some((value) => /%$/.test(value.trim())),
  };
}

function tableBlock(token: Tokens.Table, id: string): TableBlock {
  const headers = token.header.map((cell) => plainText(cell.text));
  const rawRows = token.rows.map((row) => row.map((cell) => plainText(cell.text)));
  const columns = headers.map((_col, index) =>
    parseColumn(rawRows.map((row) => row[index] ?? '')),
  );
  const cols = headers.map((col, index) =>
    columns[index].percent && !col.includes('%') ? `${col} (%)` : col,
  );
  const rows = rawRows.map((_row, rowIndex) =>
    columns.map((column) => column.cells[rowIndex] ?? null),
  );
  return { t: 'table', id, cols, rows };
}

function normalizeColumnName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/\(%\)$/, '');
}

function findColumn(table: TableBlock, name: string): string | undefined {
  const trimmed = name.trim();
  const exact = table.cols.find((col) => col.trim() === trimmed);
  if (exact !== undefined) {
    return exact;
  }
  const normalized = normalizeColumnName(trimmed);
  return table.cols.find((col) => normalizeColumnName(col) === normalized);
}

function valuesOf(table: TableBlock, index: number): Cell[] {
  return table.rows.map((row) => row[index] ?? null);
}

function isAllDistinct(values: Cell[]): boolean {
  const seen = new Set<string>();
  for (const value of values) {
    const key = value === null ? '\u0000' : String(value);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
  }
  return true;
}

function isNumericColumn(values: Cell[]): boolean {
  let seen = false;
  for (const value of values) {
    if (value === null || value === '') {
      continue;
    }
    if (typeof value !== 'number') {
      return false;
    }
    seen = true;
  }
  return seen;
}

const DATE_LIKE =
  /^(?:\d{4}[-/]\d{1,2}(?:[-/]\d{1,2})?|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}\s*q[1-4]|\d{4}年(?:\d{1,2}月)?|\d{1,2}月|q[1-4](?:\s+\d{4})?)$/i;
const MONTH_LIKE = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*$/i;

function isTemporalColumn(values: Cell[]): boolean {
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

function maxAbsColumn(table: TableBlock, index: number): number {
  let max = 0;
  for (const value of valuesOf(table, index)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      max = Math.max(max, Math.abs(value));
    }
  }
  return max;
}

function comparableScale(table: TableBlock, main: number, index: number): boolean {
  const mainMax = maxAbsColumn(table, main);
  const valueMax = maxAbsColumn(table, index);
  if (mainMax === 0) {
    return valueMax === 0;
  }
  const ratio = valueMax / mainMax;
  return ratio >= 0.1 && ratio <= 10;
}

function chartForTable(table: TableBlock): ChartBlock | undefined {
  if (table.rows.length < 3 || table.cols.length < 2) {
    return undefined;
  }
  if (!isAllDistinct(valuesOf(table, 0))) {
    return undefined;
  }

  const numeric: number[] = [];
  for (let index = 1; index < table.cols.length; index += 1) {
    if (isNumericColumn(valuesOf(table, index))) {
      numeric.push(index);
    }
  }
  if (numeric.length === 0) {
    return undefined;
  }

  let type: 'line' | 'bar';
  if (isTemporalColumn(valuesOf(table, 0))) {
    type = 'line';
  } else if (table.rows.length <= 12) {
    type = 'bar';
  } else {
    return undefined;
  }

  const main = numeric[0];
  const series = numeric.filter((index) => comparableScale(table, main, index));

  return {
    t: 'chart',
    type,
    from: table.id,
    x: table.cols[0],
    y: series.slice(0, 3).map((index) => table.cols[index]),
  };
}

export function importMarkdown(markdown: string, opts: MarkdownOptions = {}): Doc {
  const { data, body } = parseFrontMatter(markdown);
  const tokens = marked.lexer(body) as Token[];

  const headingIndices: number[] = [];
  tokens.forEach((token, index) => {
    if (token.type === 'heading' && (token as Tokens.Heading).depth === 1) {
      headingIndices.push(index);
    }
  });

  const titleIndex = headingIndices[0] ?? -1;
  const hasH2 = tokens.some((token) => token.type === 'heading' && (token as Tokens.Heading).depth === 2);
  const splitDepth = hasH2 ? 2 : headingIndices.length > 1 ? 1 : 2;

  const headingTitle =
    titleIndex >= 0 ? plainText((tokens[titleIndex] as Tokens.Heading).text) : undefined;
  const title =
    data.title || headingTitle || firstTextLine(body) || baseName(opts.name) || 'Untitled';

  const skip = new Set<number>();
  if (titleIndex >= 0) {
    skip.add(titleIndex);
  }

  let subtitle = data.subtitle;
  if (!subtitle && titleIndex >= 0) {
    let next = titleIndex + 1;
    while (next < tokens.length && isBlankToken(tokens[next])) {
      next += 1;
    }
    const candidate = tokens[next];
    if (candidate?.type === 'paragraph' && !isImageOnlyParagraph(candidate as Tokens.Paragraph)) {
      const text = plainText((candidate as Tokens.Paragraph).raw ?? (candidate as Tokens.Paragraph).text);
      if (text.length > 0 && text.length < 200) {
        subtitle = text;
        skip.add(next);
      }
    }
  }

  const tableByIndex = new Map<number, TableBlock>();
  const sectionAt = new Array<number>(tokens.length).fill(0);
  let tableCount = 0;
  let sectionIndex = -1;
  let hasContent = false;

  tokens.forEach((token, index) => {
    if (skip.has(index) || isBlankToken(token)) {
      sectionAt[index] = Math.max(sectionIndex, 0);
      return;
    }
    if (token.type === 'heading' && (token as Tokens.Heading).depth === splitDepth) {
      if (sectionIndex === -1) {
        sectionIndex = 0;
      } else if (hasContent) {
        sectionIndex += 1;
      }
      sectionAt[index] = sectionIndex;
      hasContent = true;
      return;
    }
    if (sectionIndex === -1) {
      sectionIndex = 0;
    }
    sectionAt[index] = sectionIndex;
    hasContent = true;
    if (token.type === 'table') {
      tableCount += 1;
      tableByIndex.set(index, tableBlock(token as Tokens.Table, `t${tableCount}`));
    }
  });

  const tableIndices = [...tableByIndex.keys()].sort((a, b) => a - b);

  const tableFor = (index: number): TableBlock | undefined => {
    let preceding: TableBlock | undefined;
    for (const tableIndex of tableIndices) {
      if (tableIndex >= index) {
        break;
      }
      preceding = tableByIndex.get(tableIndex);
    }
    if (preceding !== undefined) {
      return preceding;
    }
    for (const tableIndex of tableIndices) {
      if (tableIndex > index && sectionAt[tableIndex] === sectionAt[index]) {
        return tableByIndex.get(tableIndex);
      }
    }
    return undefined;
  };

  const resolveFormula: FormulaResolver = (index, formula) => {
    const calc = formula.name.toLowerCase();
    if (!CALC_NAMES.has(calc)) {
      return undefined;
    }
    const table = tableFor(index);
    if (table === undefined) {
      return undefined;
    }
    const col = findColumn(table, formula.arg);
    if (col === undefined) {
      return undefined;
    }
    return { from: table.id, col, calc: calc as CalcName };
  };

  const sections: Section[] = [];
  let current: Section = { id: '', blocks: [] };

  const startSection = (heading: string): void => {
    if (current.heading !== undefined || current.blocks.length > 0 || current.notes !== undefined) {
      sections.push(current);
    }
    current = { id: '', heading, blocks: [] };
  };

  tokens.forEach((token, index) => {
    if (skip.has(index) || isBlankToken(token)) {
      return;
    }

    switch (token.type) {
      case 'heading': {
        const heading = token as Tokens.Heading;
        const text = plainText(heading.text);
        if (heading.depth === splitDepth) {
          startSection(text);
        } else if (heading.depth >= 3) {
          current.blocks.push({ t: 'h', text, level: heading.depth >= 4 ? 4 : 3 });
        } else {
          current.blocks.push({ t: 'h', text, level: 3 });
        }
        break;
      }

      case 'paragraph': {
        const paragraph = token as Tokens.Paragraph;
        const { notes, rest } = takeNotes(paragraph.raw ?? paragraph.text);
        if (notes) {
          addNotes(current, notes);
        }
        if (rest === '') {
          break;
        }
        const withoutNotes: Tokens.Paragraph = { ...paragraph, raw: rest, text: rest };
        current.blocks.push(paragraphBlock(withoutNotes));
        break;
      }

      case 'list': {
        const list = token as Tokens.List;
        const stats = statBlocks(list, index, resolveFormula);
        if (stats) {
          current.blocks.push(...stats);
          break;
        }
        current.blocks.push({
          t: 'list',
          items: flattenList(list),
          ...(list.ordered ? { ordered: true } : {}),
        });
        break;
      }

      case 'blockquote':
        current.blocks.push(blockquoteBlock(token as Tokens.Blockquote));
        break;

      case 'code': {
        current.blocks.push(codeBlock(token as Tokens.Code));
        break;
      }

      case 'table': {
        const table = tableByIndex.get(index);
        if (table !== undefined) {
          current.blocks.push(table);
        }
        break;
      }

      case 'html': {
        const html = token as Tokens.HTML;
        const { notes, rest } = takeNotes(html.text);
        if (notes) {
          addNotes(current, notes);
        }
        if (rest !== '') {
          const text = stripInlineHtml(rest);
          if (text !== '') {
            current.blocks.push({ t: 'p', text });
          }
        }
        break;
      }

      case 'hr':
        current.blocks.push({ t: 'divider' });
        break;

      case 'text': {
        const text = stripInlineHtml((token as Tokens.Text).raw ?? (token as Tokens.Text).text);
        if (text !== '') {
          current.blocks.push({ t: 'p', text });
        }
        break;
      }

      default:
        break;
    }
  });

  if (current.heading !== undefined || current.blocks.length > 0 || current.notes !== undefined) {
    sections.push(current);
  }

  for (const section of sections) {
    const blocks: Block[] = [];
    for (const block of section.blocks) {
      if (block.t === 'table') {
        const chart = chartForTable(block);
        if (chart) {
          blocks.push(chart);
        }
      }
      blocks.push(block);
    }
    section.blocks = blocks;
  }

  const theme = THEMES.includes(data.theme as ThemeId) ? (data.theme as ThemeId) : undefined;
  const meta =
    data.author || data.date
      ? { ...(data.author ? { author: data.author } : {}), ...(data.date ? { date: data.date } : {}) }
      : undefined;

  const doc: Doc = {
    v: 1,
    title,
    lang: data.lang || detectLang(`${title}\n${subtitle ?? ''}\n${body}`),
    sections,
  };
  if (subtitle) {
    doc.subtitle = subtitle;
  }
  if (theme) {
    doc.theme = theme;
  }
  if (meta) {
    doc.meta = meta;
  }

  return normalize(doc);
}
