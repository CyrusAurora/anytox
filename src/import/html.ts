import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';
import { extractDoc } from '../extract.js';
import type { Doc } from '../schema.js';
import { importMarkdown } from './markdown.js';

export type HtmlParser = (html: string) => Document;

export interface HtmlOptions {
  name?: string;
  url?: string;
  parse?: HtmlParser;
}

function loadLinkedom(): typeof import('linkedom') {
  if (typeof process === 'undefined' || typeof process.getBuiltinModule !== 'function') {
    throw new Error('HTML parsing requires a DOM implementation');
  }
  const module = process.getBuiltinModule('node:module');
  const require = module.createRequire(import.meta.url);
  return require('linkedom') as typeof import('linkedom');
}

function defaultParser(html: string): Document {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(html, 'text/html');
  }
  const { parseHTML } = loadLinkedom();
  const { document } = parseHTML(html);
  return document as unknown as Document;
}

const ANYTOX_SCRIPT = /<script\b[^>]*\sid\s*=\s*(["'])anytox-doc\1/i;
const DROP_SELECTOR = 'script,style,nav,footer,aside,form,iframe,svg,noscript';
const MIN_CONTENT_LENGTH = 200;
const EXCERPT_LIMIT = 200;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripSiteSuffix(title: string, sites: Array<string | null | undefined>): string {
  let result = title.trim();
  for (const site of sites) {
    const name = site?.trim();
    if (!name) {
      continue;
    }
    const pattern = new RegExp(`\\s+[|-]\\s+${escapeRegExp(name)}$`, 'i');
    const stripped = result.replace(pattern, '').trim();
    if (stripped !== '' && stripped !== result) {
      result = stripped;
    }
  }
  return result;
}

function resolveImage(src: string, base?: string): string | undefined {
  const value = src.trim();
  if (value === '') {
    return undefined;
  }
  if (value.toLowerCase().startsWith('data:')) {
    return value;
  }
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function prepareContent(html: string, parse: HtmlParser, base?: string): string {
  const document = parse(`<!doctype html><html><body>${html}</body></html>`);
  const body = document.body;
  if (!body) {
    return '';
  }

  for (const element of Array.from(body.querySelectorAll(DROP_SELECTOR))) {
    element.remove();
  }

  for (const image of Array.from(body.querySelectorAll('img'))) {
    const anchor = image.closest('a');
    const src = resolveImage(image.getAttribute('src') ?? '', base);
    if (!src) {
      image.remove();
      if (
        anchor !== null &&
        anchor.parentNode !== null &&
        (anchor.textContent ?? '').trim() === '' &&
        anchor.querySelector('img') === null
      ) {
        anchor.remove();
      }
      continue;
    }
    image.setAttribute('src', src);
    image.removeAttribute('srcset');
    if (
      anchor !== null &&
      (anchor.textContent ?? '').trim() === '' &&
      Array.from(anchor.querySelectorAll('img')).every((candidate) => candidate === image)
    ) {
      anchor.replaceWith(image);
    }
  }

  const headings = Array.from(body.querySelectorAll('h1,h2,h3,h4,h5,h6'));
  if (headings.length > 0) {
    const levels = headings.map((heading) => Number.parseInt(heading.tagName.slice(1), 10));
    const delta = 2 - Math.min(...levels);
    if (delta !== 0) {
      for (const heading of headings) {
        const level = Number.parseInt(heading.tagName.slice(1), 10);
        const next = Math.min(6, Math.max(1, level + delta));
        const replacement = heading.ownerDocument.createElement(`h${next}`);
        replacement.innerHTML = heading.innerHTML;
        heading.replaceWith(replacement);
      }
    }
  }

  return body.innerHTML;
}

function cellText(cell: Element): string {
  return (cell.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}

function rowCells(row: Element): string[] {
  return Array.from(row.children)
    .filter((cell) => cell.tagName === 'TH' || cell.tagName === 'TD')
    .map(cellText);
}

function gfmTable(node: HTMLElement): string {
  const rows = Array.from(node.querySelectorAll('tr')).map(rowCells);
  const nonEmpty = rows.filter((row) => row.length > 0);
  if (nonEmpty.length === 0) {
    return '';
  }

  const header = nonEmpty[0];
  const body = nonEmpty.slice(1);
  const width = Math.max(...nonEmpty.map((row) => row.length));
  const pad = (row: string[]): string[] =>
    Array.from({ length: width }, (_value, index) => row[index] ?? '');

  const lines = [
    `| ${pad(header).join(' | ')} |`,
    `| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
    ...body.map((row) => `| ${pad(row).join(' | ')} |`),
  ];
  return `\n\n${lines.join('\n')}\n\n`;
}

function createTurndown(): TurndownService {
  const service = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
  });
  service.addRule('gfmTable', {
    filter: 'table',
    replacement: (_content, node) => gfmTable(node),
  });
  return service;
}

function metaContent(document: Document, selector: string): string | undefined {
  const value = document.querySelector(selector)?.getAttribute('content')?.trim();
  return value ? value : undefined;
}

export function importHtml(html: string, opts: HtmlOptions = {}): Doc {
  if (ANYTOX_SCRIPT.test(html)) {
    return extractDoc(html);
  }

  const parse = opts.parse ?? defaultParser;
  const document = parse(html);
  const originalBody = document.body?.innerHTML ?? '';
  const ogSiteName = metaContent(document, 'meta[property="og:site_name"]');

  const article = new Readability(document).parse();
  const articleText = article?.textContent?.trim() ?? '';
  const contentHtml =
    article?.content && articleText.length >= MIN_CONTENT_LENGTH ? article.content : originalBody;

  const markdown = createTurndown().turndown(prepareContent(contentHtml, parse, opts.url));
  const doc = importMarkdown(markdown, { name: opts.name });

  const title = article?.title ? stripSiteSuffix(article.title, [article.siteName, ogSiteName]) : '';
  if (title !== '') {
    doc.title = title;
  }

  const excerpt = article?.excerpt?.trim();
  if (!doc.subtitle && excerpt) {
    doc.subtitle = excerpt.slice(0, EXCERPT_LIMIT).trim();
  }

  const meta = { ...(doc.meta ?? {}) };
  if (opts.url) {
    meta.source = opts.url;
  }
  const byline = article?.byline?.trim();
  if (byline) {
    meta.author = byline;
  }
  if (Object.keys(meta).length > 0) {
    doc.meta = meta;
  }

  return doc;
}
