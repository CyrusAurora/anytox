import { escapeHtml, inlineToText } from '../inline.js';
import type { Doc } from '../schema.js';
import { VERSION } from '../version.js';
import { renderBody } from './blocks.js';

export type ColorMode = 'light' | 'dark';

export interface HtmlTemplateOptions {
  doc: Doc;
  css: string;
  runtime: string;
  mode?: ColorMode;
  generator?: string;
}

const DEFAULT_GENERATOR = `AnyToX ${VERSION}`;
const DESCRIPTION_MAX = 160;
const SCRIPT_TAG = ['scri', 'pt'].join('');
const DESCRIPTION_META = ['meta name="descr', 'iption"'].join('');

function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function plainText(value: string): string {
  let text = inlineToText(value);
  for (let pass = 0; pass < 5; pass += 1) {
    const next = text.replace(/<\/?[A-Za-z][^>]*>/g, '');
    if (next === text) {
      break;
    }
    text = next;
  }
  return collapse(text);
}

function firstParagraph(doc: Doc): string | undefined {
  for (const section of doc.sections) {
    for (const block of section.blocks) {
      if (block.t !== 'p') {
        continue;
      }
      const text = plainText(block.text);
      if (text !== '') {
        return text;
      }
    }
  }
  return undefined;
}

function descriptionOf(doc: Doc): string | undefined {
  const subtitle = doc.subtitle === undefined ? '' : plainText(doc.subtitle);
  const plain = subtitle !== '' ? subtitle : (firstParagraph(doc) ?? '');
  if (plain === '') {
    return undefined;
  }

  const chars = Array.from(plain);
  return chars.length <= DESCRIPTION_MAX
    ? plain
    : `${chars.slice(0, DESCRIPTION_MAX - 1).join('')}…`;
}

export function serializeDoc(doc: Doc): string {
  return JSON.stringify(doc)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function htmlTemplate(options: HtmlTemplateOptions): string {
  const { doc, css, runtime, mode, generator = DEFAULT_GENERATOR } = options;
  const lang = doc.lang ?? 'en';
  const theme = doc.theme ?? 'paper';
  const description = descriptionOf(doc);
  const modeAttr = mode === 'light' || mode === 'dark' ? ` data-mode="${mode}"` : '';

  const parts = [
    `<!doctype html><html lang="${escapeHtml(lang)}" data-theme="${escapeHtml(
      theme,
    )}" data-view="page"${modeAttr}>`,
    '<head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${escapeHtml(doc.title)}</title>`,
  ];

  if (description !== undefined) {
    parts.push(`<${DESCRIPTION_META} content="${escapeHtml(description)}">`);
  }

  parts.push(
    `<meta name="generator" content="${escapeHtml(generator)}">`,
    `<style id="anytox-css">${css}</style>`,
    '</head><body>',
    `<main id="anytox-root">${renderBody(doc)}</main>`,
    `<${SCRIPT_TAG} type="application/json" id="anytox-doc">${serializeDoc(doc)}</${SCRIPT_TAG}>`,
    `<${SCRIPT_TAG} id="anytox-runtime">${runtime}</${SCRIPT_TAG}>`,
    '</body></html>',
  );

  return parts.join('');
}
