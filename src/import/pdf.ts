import { extractText, getDocumentProxy, getMeta } from 'unpdf';
import type { Doc } from '../schema.js';
import { docFromItems } from './text.js';
import type { TextItem } from './text.js';

export interface PdfOptions {
  name?: string;
}

interface Heading {
  text: string;
  level: 1 | 2;
}

const SECTION_WORDS =
  /^(?:abstract|introduction|related work|method|methods|methodology|experiment|experiments|result|results|discussion|conclusion|conclusions|references|appendix|acknowledg(?:e)?ments?|bibliography|摘要|引言|结论|参考文献)$/i;

const REFERENCES = /^(?:references|参考文献)$/i;

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const BARE_PAGE_NUMBER = /^(?:[-–—]\s*)?\d{1,4}\.?(?:\s*[-–—])?$/;
const LABELED_PAGE_NUMBER =
  /^(?:page|p\.?|第)\s*\d{1,4}(?:\s*(?:of|\/|页)\s*\d{1,4})?\s*页?$/i;
const RATIO_PAGE_NUMBER = /^\d{1,4}\s*(?:\/|of)\s*\d{1,4}$/i;

const TERMINAL = /[.!?。！？]$/;
const CONTINUATION = /[,.;:)\]}"'’”]/;

const TITLE_BOILERPLATE =
  /permission|copyright|licen[cs]e|arxiv|preprint|proceedings|conference|journal|doi|©|all rights reserved|http/i;
const CITATION = /\[\s*\d+(?:\s*[,;–—-]\s*\d+)*\s*\]/;
const MATH_SYMBOLS = /[·×±=]/;

function meaningfulTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const title = value.replace(/\s+/g, ' ').trim();
  if (title === '' || /^untitled$/i.test(title)) {
    return undefined;
  }
  if (/\.(?:docx?|pdf|txt|md|markdown|html?|rtf|odt)$/i.test(title)) {
    return undefined;
  }
  return title;
}

function titleFromName(name?: string): string | undefined {
  if (!name) {
    return undefined;
  }
  const base = (name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]*$/, '').trim();
  return base === '' ? undefined : base;
}

function isPageNumber(line: string): boolean {
  const value = line.trim();
  if (value === '') {
    return false;
  }
  return (
    BARE_PAGE_NUMBER.test(value) ||
    LABELED_PAGE_NUMBER.test(value) ||
    RATIO_PAGE_NUMBER.test(value)
  );
}

function isCjk(char: string): boolean {
  return CJK.test(char);
}

function digitGroups(value: string): number {
  return value.match(/\d+/g)?.length ?? 0;
}

function numberGroups(value: string): number {
  return value.match(/\d+(?:[.,]\d+)*/g)?.length ?? 0;
}

function stripLeadingNumber(value: string): string {
  return value
    .replace(/^\s*[（(]\s*\d+(?:\.\d+)*\s*[）)]\s*/u, '')
    .replace(/^\s*\d+(?:\.\d+)*(?:\s*[.)、])\s*/u, '')
    .replace(/^\s*\d+(?:\.\d+)*\s+/u, '');
}

function nonLetterRatio(value: string): number {
  const chars = Array.from(value.replace(/\s+/gu, ''));
  if (chars.length === 0) {
    return 1;
  }
  const nonLetters = chars.filter((char) => !/\p{L}/u.test(char)).length;
  return nonLetters / chars.length;
}

function looksLikeData(value: string): boolean {
  const body = stripLeadingNumber(value);
  if (CITATION.test(body) || MATH_SYMBOLS.test(body)) {
    return true;
  }
  if (numberGroups(body) >= 2) {
    return true;
  }
  return nonLetterRatio(body) > 0.4;
}

function isAbstractHeading(line: string): boolean {
  return /^(?:abstract\b|摘要)/i.test(unnumbered(line));
}

function isNameList(line: string): boolean {
  const tokens = line
    .split(/[,，]/u)
    .map((token) => token.trim().replace(/^(?:and|&)\s+/i, ''))
    .filter((token) => token !== '');
  if (tokens.length < 3) {
    return false;
  }
  return tokens.filter((token) => /^\p{Lu}/u.test(token)).length >= 3;
}

function dropFrontMatter(page: string[]): string[] {
  const abstractIndex = page.findIndex((line) => isAbstractHeading(line));
  if (abstractIndex < 0) {
    return page;
  }
  return page.filter((line, index) => {
    if (index >= abstractIndex || line === '') {
      return true;
    }
    return !line.includes('@') && !isNameList(line);
  });
}

function isBoilerplateTitle(value: string): boolean {
  return (
    TITLE_BOILERPLATE.test(value) ||
    /[,，]$/u.test(value) ||
    /^\p{Ll}/u.test(value) ||
    digitGroups(value) >= 3
  );
}

function pickTitle(lines: string[]): { title: string; index: number } | undefined {
  for (let index = 0; index < lines.length; index += 1) {
    const value = lines[index].trim();
    if (value === '' || value.length >= 150 || isBoilerplateTitle(value)) {
      continue;
    }
    return { title: value, index };
  }
  return undefined;
}

function detectLang(text: string): 'zh-CN' | 'en' {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) {
    return 'en';
  }
  const cjk = letters.filter((letter) => isCjk(letter)).length;
  return cjk / letters.length > 0.2 ? 'zh-CN' : 'en';
}

function repeatedLines(pages: string[][]): Set<string> {
  const repeated = new Set<string>();
  if (pages.length < 2) {
    return repeated;
  }

  const counts = new Map<string, number>();
  for (const lines of pages) {
    const seen = new Set(lines.filter((line) => line !== ''));
    for (const line of seen) {
      counts.set(line, (counts.get(line) ?? 0) + 1);
    }
  }

  const threshold = pages.length / 2;
  for (const [line, count] of counts) {
    if (count > threshold) {
      repeated.add(line);
    }
  }
  return repeated;
}

function joinHyphenated(lines: string[]): string[] {
  const result: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const value = lines[index].trim();
    if (value === '') {
      result.push('');
      continue;
    }

    let line = value;
    while (index + 1 < lines.length) {
      const next = lines[index + 1].trim();
      if (!/[-‐]$/.test(line) || !/^[a-z]/.test(next)) {
        break;
      }
      line = line.slice(0, -1) + next;
      index += 1;
    }
    result.push(line);
  }

  return result;
}

function unnumbered(value: string): string {
  return value
    .replace(/^[\s\d.、)）(（]+/, '')
    .replace(/[:：]\s*$/, '')
    .trim();
}

function isReferences(value: string): boolean {
  return REFERENCES.test(unnumbered(value));
}

function isKnownSection(value: string): boolean {
  return SECTION_WORDS.test(unnumbered(value));
}

function detectHeading(line: string): Heading | undefined {
  const text = line.trim();
  if (text === '' || text.length >= 80 || looksLikeData(text)) {
    return undefined;
  }

  if (/^第[一二三四五六七八九十百零〇\d]+[章节篇部]/.test(text)) {
    return { text, level: 1 };
  }
  if (/^[一二三四五六七八九十]+、/.test(text)) {
    return { text, level: 1 };
  }
  if (/^[（(][一二三四五六七八九十\d]+[）)]/.test(text)) {
    return { text, level: 2 };
  }
  if (/^\d{1,2}(?:\.\d{1,2})+(?:[.)、]\s*|\s+)[A-Z\u4e00-\u9fff]/.test(text)) {
    return { text, level: 2 };
  }
  if (/^\d{1,2}(?:[.)、]\s*|\s+)[A-Z\u4e00-\u9fff]/.test(text)) {
    return { text, level: 1 };
  }

  if (SECTION_WORDS.test(unnumbered(text))) {
    return { text, level: 1 };
  }

  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length >= 2 && text === text.toUpperCase() && /[A-Z]/.test(text)) {
    return { text, level: 1 };
  }

  return undefined;
}

function continues(previous: string, next: string): boolean {
  const before = previous.trimEnd();
  const after = next.trimStart();
  if (after === '' || TERMINAL.test(before)) {
    return false;
  }

  const first = after.charAt(0);
  return isCjk(first) || /[a-z]/.test(first) || CONTINUATION.test(first);
}

function separator(previous: string, next: string): string {
  const before = previous.slice(-1);
  const after = next.trimStart().charAt(0);
  return isCjk(before) || isCjk(after) ? '' : ' ';
}

function buildItems(lines: string[]): TextItem[] {
  const items: TextItem[] = [];
  let paragraph = '';
  let inReferences = false;
  let references: string[] = [];

  const pushReferences = (): void => {
    if (references.length > 0) {
      items.push({ t: 'list', items: references });
      references = [];
    }
  };

  const flush = (): void => {
    const text = paragraph.trim();
    paragraph = '';
    if (text === '') {
      return;
    }
    if (inReferences) {
      if (references.length < 10) {
        references.push(text);
      }
      return;
    }
    items.push({ t: 'paragraph', text });
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      flush();
      continue;
    }

    const heading = detectHeading(line);
    if (heading && (!inReferences || isKnownSection(heading.text))) {
      flush();
      const referencesHeading = isReferences(heading.text);
      if (inReferences && !referencesHeading) {
        pushReferences();
        inReferences = false;
      }
      items.push({ t: 'heading', text: heading.text, level: heading.level });
      if (referencesHeading) {
        inReferences = true;
      }
      continue;
    }

    if (paragraph === '') {
      paragraph = line;
    } else if (continues(paragraph, line)) {
      paragraph += separator(paragraph, line) + line;
    } else {
      flush();
      paragraph = line;
    }
  }

  flush();
  pushReferences();
  return items;
}

export async function importPdf(bytes: Uint8Array, opts: PdfOptions = {}): Promise<Doc> {
  const pdf = await getDocumentProxy(bytes);

  try {
    let metadataTitle: string | undefined;
    try {
      const { info } = await getMeta(pdf);
      metadataTitle = meaningfulTitle(info.Title);
    } catch {
      metadataTitle = undefined;
    }

    const extracted = await extractText(pdf, { mergePages: false });
    const pages = extracted.text.map((page) =>
      page
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.trim()),
    );

    const withoutPageNumbers = pages.map((page) => page.filter((line) => !isPageNumber(line)));
    const repeated = repeatedLines(withoutPageNumbers);
    const kept = withoutPageNumbers.map((page) =>
      page.filter((line) => line === '' || !repeated.has(line)),
    );

    const cleaned = kept.map((page, index) => (index === 0 ? dropFrontMatter(page) : page));

    const lines: string[] = [];
    cleaned.forEach((page, index) => {
      if (index > 0) {
        lines.push('');
      }
      lines.push(...page);
    });

    if (lines.every((line) => line.trim() === '')) {
      throw new Error('This PDF has no text layer (scanned). Run OCR first.');
    }

    const logical = joinHyphenated(lines);

    let title = metadataTitle;
    if (title === undefined) {
      const picked = pickTitle(logical);
      if (picked) {
        title = picked.title;
        logical.splice(picked.index, 1);
      }
    }

    const doc = docFromItems(title ?? titleFromName(opts.name) ?? 'Untitled', buildItems(logical));
    doc.lang = detectLang([doc.title, ...logical].join('\n'));
    return doc;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
