import { importCsv } from './csv.js';
import { importHtml } from './html.js';
import { importMarkdown } from './markdown.js';
import { importPdf } from './pdf.js';
import { importText } from './text.js';
import { validate } from '../schema.js';
import type { Doc, Issue } from '../schema.js';

export type ImportKind = 'markdown' | 'csv' | 'text' | 'pdf' | 'html' | 'json';

export interface ImportSource {
  name?: string;
  text?: string;
  bytes?: Uint8Array;
  mime?: string;
  url?: string;
}

const EXTENSIONS: Record<string, ImportKind> = {
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  csv: 'csv',
  tsv: 'csv',
  txt: 'text',
  pdf: 'pdf',
  html: 'html',
  htm: 'html',
  json: 'json',
};

const MIME_TYPES: Record<string, ImportKind> = {
  'text/markdown': 'markdown',
  'text/x-markdown': 'markdown',
  'text/csv': 'csv',
  'application/csv': 'csv',
  'text/tab-separated-values': 'csv',
  'text/plain': 'text',
  'text/html': 'html',
  'application/xhtml+xml': 'html',
  'application/pdf': 'pdf',
  'application/json': 'json',
  'application/manifest+json': 'json',
};

function extensionKind(name?: string): ImportKind | undefined {
  if (!name) {
    return undefined;
  }
  const match = /\.([A-Za-z0-9]+)$/.exec(name);
  return match ? EXTENSIONS[match[1].toLowerCase()] : undefined;
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

function startsWithPdf(bytes?: Uint8Array): boolean {
  if (!bytes || bytes.length < 5) {
    return false;
  }
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

function sniffHtml(text: string): boolean {
  return /^\s*<!doctype\s+html/i.test(text) || /^\s*<html[\s>]/i.test(text);
}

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

function sniffCsv(text: string): boolean {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  const sample = lines.slice(0, 5);
  if (sample.length < 2) {
    return false;
  }
  for (const delimiter of [',', '\t', ';']) {
    const counts = sample.map((line) => countDelimiter(line, delimiter));
    if (counts[0] > 0 && counts.every((count) => count === counts[0])) {
      return true;
    }
  }
  return false;
}

function sniffMarkdown(text: string): boolean {
  return /(^|\n)#\s/.test(text) || /\|\s*:?-{3,}:?\s*\|/.test(text) || /```/.test(text);
}

function mimeKind(mime?: string): ImportKind | undefined {
  if (!mime) {
    return undefined;
  }
  const base = mime.split(';')[0].trim().toLowerCase();
  return MIME_TYPES[base];
}

function issueText(issues: Issue[]): string {
  return issues.map((issue) => `${issue.path === '' ? '/' : issue.path}: ${issue.message}`).join('; ');
}

export function importJson(text: string): Doc {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid AnyToX document JSON: ${detail}`);
  }

  const issues = validate(parsed);
  if (issues.length > 0) {
    throw new Error(`Invalid AnyToX document: ${issueText(issues)}`);
  }

  return parsed as Doc;
}

export function detectKind(input: ImportSource): ImportKind {
  const byExtension = extensionKind(input.name);
  if (byExtension) {
    return byExtension;
  }

  if (startsWithPdf(input.bytes)) {
    return 'pdf';
  }

  const text = input.text ?? (input.bytes ? decode(input.bytes) : undefined);
  if (text !== undefined) {
    if (sniffHtml(text)) {
      return 'html';
    }
    if (sniffCsv(text)) {
      return 'csv';
    }
    if (sniffMarkdown(text)) {
      return 'markdown';
    }
  }

  return mimeKind(input.mime) ?? 'text';
}

export async function importAny(input: ImportSource): Promise<Doc> {
  const kind = detectKind(input);

  if (kind === 'pdf') {
    if (!input.bytes) {
      throw new Error('import requires text or bytes');
    }
    return importPdf(input.bytes, { name: input.name });
  }

  const text = input.text ?? (input.bytes ? decode(input.bytes) : undefined);
  if (text === undefined) {
    throw new Error('import requires text or bytes');
  }

  switch (kind) {
    case 'markdown':
      return importMarkdown(text, { name: input.name });
    case 'csv':
      return importCsv(text, { name: input.name });
    case 'text':
      return importText(text, { name: input.name });
    case 'html':
      return importHtml(text, { name: input.name, url: input.url });
    case 'json':
      return importJson(text);
    default:
      throw new Error('not yet supported');
  }
}

export { importCsv, parseCsv } from './csv.js';
export { importHtml } from './html.js';
export { importMarkdown } from './markdown.js';
export { importPdf } from './pdf.js';
export { importText } from './text.js';
