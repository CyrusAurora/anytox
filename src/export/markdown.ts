import { resolveStat } from '../calc.js';
import type { Block, Cell, Doc, ListItem, Section, StatBlock, TableBlock } from '../schema.js';

const ALERT_LABELS = {
  info: 'NOTE',
  tip: 'TIP',
  warn: 'WARNING',
} as const;

function frontMatterValue(value: string): string {
  const single = value.replace(/\r?\n/g, ' ').trim();
  if (single === '') {
    return '""';
  }
  if (!/[:#'"]/.test(single)) {
    return single;
  }
  if (!single.includes('"')) {
    return `"${single}"`;
  }
  if (!single.includes("'")) {
    return `'${single}'`;
  }
  return `"${single.replace(/"/g, "'")}"`;
}

function frontMatter(doc: Doc): string {
  const lines = [`title: ${frontMatterValue(doc.title)}`];
  if (doc.subtitle !== undefined && doc.subtitle !== '') {
    lines.push(`subtitle: ${frontMatterValue(doc.subtitle)}`);
  }
  if (doc.lang !== undefined && doc.lang !== '') {
    lines.push(`lang: ${frontMatterValue(doc.lang)}`);
  }
  if (doc.theme !== undefined) {
    lines.push(`theme: ${frontMatterValue(doc.theme)}`);
  }
  const author = doc.meta?.author;
  if (author !== undefined && author !== '') {
    lines.push(`author: ${frontMatterValue(author)}`);
  }
  const date = doc.meta?.date;
  if (date !== undefined && date !== '') {
    lines.push(`date: ${frontMatterValue(date)}`);
  }
  return `---\n${lines.join('\n')}\n---`;
}

function fence(text: string, lang?: string): string {
  const runs = text.match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  const marker = '`'.repeat(Math.max(3, longest + 1));
  return `${marker}${lang ?? ''}\n${text}\n${marker}`;
}

function listLines(items: ListItem[], ordered: boolean, depth = 0): string[] {
  const indent = ordered ? '   '.repeat(depth) : '  '.repeat(depth);
  const childIndent = ordered ? '   ' : '  ';
  const lines: string[] = [];

  items.forEach((item, index) => {
    const marker = ordered ? `${index + 1}.` : '-';
    const text = typeof item === 'string' ? item : item.text;
    lines.push(`${indent}${marker} ${text}`);
    if (typeof item !== 'string') {
      item.items.forEach((child, childIndex) => {
        const childMarker = ordered ? `${childIndex + 1}.` : '-';
        lines.push(`${indent}${childIndent}${childMarker} ${child}`);
      });
    }
  });

  return lines;
}

function quoteLines(text: string, cite?: string): string {
  const lines = text.split(/\r?\n/).map((line) => (line === '' ? '>' : `> ${line}`));
  if (cite !== undefined && cite !== '') {
    lines.push(`> — ${cite}`);
  }
  return lines.join('\n');
}

function calloutLines(text: string, tone: keyof typeof ALERT_LABELS): string {
  const label = ALERT_LABELS[tone];
  const body = text.split(/\r?\n/).map((line) => (line === '' ? '>' : `> ${line}`));
  return [`> [!${label}]`, ...body].join('\n');
}

function imageBlock(src: string, alt: string | undefined, caption: string | undefined): string {
  const target = src.startsWith('asset:') ? `assets/${src.slice('asset:'.length)}` : src;
  const title =
    caption === undefined || caption === '' ? '' : ` "${caption.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return `![${alt ?? ''}](${target}${title})`;
}

function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) {
    return '';
  }
  return String(cell)
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ');
}

function tableMarkdown(block: TableBlock): string {
  const header = `| ${block.cols.map(cellText).join(' | ')} |`;
  const divider = `| ${block.cols.map(() => '---').join(' | ')} |`;
  const rows = block.rows.map((row) => `| ${row.map(cellText).join(' | ')} |`);
  return [header, divider, ...rows].join('\n');
}

function statLine(doc: Doc, block: StatBlock): string {
  const formula =
    block.value === undefined &&
    block.from !== undefined &&
    block.col !== undefined &&
    block.calc !== undefined
      ? `=${block.calc}(${block.col})${block.unit ?? ''}`
      : resolveStat(doc, block).text;
  return `- **${block.label}:** ${formula}`.trimEnd();
}

function renderBlock(doc: Doc, block: Block): string {
  switch (block.t) {
    case 'p':
      return block.text;
    case 'h':
      return `${block.level === 4 ? '####' : '###'} ${block.text}`;
    case 'list':
      return listLines(block.items, block.ordered === true).join('\n');
    case 'quote':
      return quoteLines(block.text, block.cite);
    case 'callout':
      return calloutLines(block.text, block.tone ?? 'info');
    case 'code':
      return fence(block.text, block.lang);
    case 'img':
      return imageBlock(block.src, block.alt, block.caption);
    case 'table':
      return tableMarkdown(block);
    case 'chart':
      return '';
    case 'stat':
      return statLine(doc, block);
    case 'diagram':
      return fence(block.text, 'flow');
    case 'divider':
      return '---';
    default:
      return '';
  }
}

function notesMarkdown(notes: string): string {
  return `<!-- notes: ${notes.replace(/--!?>/g, '-- >')} -->`;
}

function sectionMarkdown(doc: Doc, section: Section): string {
  const parts: string[] = [];
  if (section.heading !== undefined && section.heading !== '') {
    parts.push(`## ${section.heading}`);
  }

  let stats: string[] = [];
  const flushStats = (): void => {
    if (stats.length > 0) {
      parts.push(stats.join('\n'));
      stats = [];
    }
  };

  for (const block of section.blocks) {
    if (block.t === 'stat') {
      stats.push(statLine(doc, block));
      continue;
    }
    flushStats();
    const rendered = renderBlock(doc, block);
    if (rendered !== '') {
      parts.push(rendered);
    }
  }
  flushStats();

  if (section.notes !== undefined && section.notes !== '') {
    parts.push(notesMarkdown(section.notes));
  }

  return parts.join('\n\n');
}

export function docToMarkdown(doc: Doc): string {
  const parts = [frontMatter(doc)];
  for (const section of doc.sections) {
    const rendered = sectionMarkdown(doc, section);
    if (rendered !== '') {
      parts.push(rendered);
    }
  }
  return `${parts.join('\n\n')}\n`;
}
