import { RUNTIME_JS } from '../generated/runtime.js';
import type { Doc } from '../schema.js';
import { BASE_CSS } from './styles.js';
import { htmlTemplate } from './template.js';
import { THEME_CSS } from './themes.js';

export type { ColorMode, HtmlTemplateOptions } from './template.js';
export { htmlTemplate, serializeDoc } from './template.js';

export interface RenderHtmlOptions {
  runtime?: string;
  generator?: string;
}

export function renderHtml(doc: Doc, opts: RenderHtmlOptions = {}): string {
  return htmlTemplate({
    doc,
    css: `${BASE_CSS}${THEME_CSS}`,
    runtime: opts.runtime ?? RUNTIME_JS,
    generator: opts.generator,
  });
}
