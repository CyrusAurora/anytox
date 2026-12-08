import { normalize } from '../schema.js';
import type { Doc, Section } from '../schema.js';

export interface TextOptions {
  name?: string;
}

export type TextItem =
  | { t: 'heading'; text: string; level?: 1 | 2 }
  | { t: 'paragraph'; text: string }
  | { t: 'list'; items: string[]; ordered?: boolean };

type Chunk =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; items: string[]; ordered: boolean };

export function docFromItems(title: string, items: TextItem[]): Doc {
  const sections: Section[] = [];
  let current: Section = { id: '', blocks: [] };

  const flush = (): void => {
    if (current.heading !== undefined || current.blocks.length > 0) {
      sections.push(current);
    }
  };

  for (const item of items) {
    if (item.t === 'heading') {
      if (item.level === 2) {
        current.blocks.push({ t: 'h', text: item.text, level: 3 });
        continue;
      }
      flush();
      current = { id: '', heading: item.text, blocks: [] };
      continue;
    }

    if (item.t === 'list') {
      current.blocks.push({
        t: 'list',
        items: item.items,
        ...(item.ordered ? { ordered: true } : {}),
      });
      continue;
    }

    current.blocks.push({ t: 'p', text: item.text });
  }

  flush();
  return normalize({ v: 1, title, sections });
}

const LIST = /^\s*(?:[-*•]|\d+\.)\s+/;
const ORDERED_LIST = /^\s*\d+\.\s+/;
const TERMINAL = /[.。!！?？:：]\s*$/;

function stripMarker(line: string): string {
  return line.replace(LIST, '').trim();
}

function hasTerminal(value: string): boolean {
  return TERMINAL.test(value);
}

function chunk(lines: string[], start: number): Chunk[] {
  const chunks: Chunk[] = [];
  let index = start;

  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === '') {
      index += 1;
      continue;
    }

    if (LIST.test(line)) {
      const items: string[] = [];
      const ordered = ORDERED_LIST.test(line);
      while (index < lines.length && LIST.test(lines[index])) {
        items.push(stripMarker(lines[index]));
        index += 1;
      }
      chunks.push({ kind: 'list', items, ordered });
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() !== '' && !LIST.test(lines[index])) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    chunks.push({ kind: 'paragraph', lines: paragraph });
  }

  return chunks;
}

function nameTitle(name?: string): string {
  if (!name) {
    return 'Untitled';
  }
  const base = (name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]*$/, '').trim();
  return base === '' ? 'Untitled' : base;
}

export function importText(text: string, opts: TextOptions = {}): Doc {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');

  let firstLineIndex = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() !== '') {
      firstLineIndex = index;
      break;
    }
  }

  const firstLine = firstLineIndex >= 0 ? lines[firstLineIndex].trim() : '';
  let title = nameTitle(opts.name);
  let start = 0;
  if (firstLine !== '' && firstLine.length < 60 && !LIST.test(firstLine)) {
    title = firstLine;
    start = firstLineIndex + 1;
  }

  const chunks = chunk(lines, start);
  const items: TextItem[] = [];

  chunks.forEach((item, index) => {
    if (item.kind === 'list') {
      items.push({
        t: 'list',
        items: item.items,
        ...(item.ordered ? { ordered: true } : {}),
      });
      return;
    }

    const value = item.lines.join('\n').trim();
    const headingCandidate =
      item.lines.length === 1 &&
      value.length < 60 &&
      !hasTerminal(value) &&
      index < chunks.length - 1;

    if (headingCandidate) {
      items.push({ t: 'heading', text: value });
      return;
    }

    items.push({ t: 'paragraph', text: value });
  });

  return docFromItems(title, items);
}
