import { resolveStat } from '../calc.js';
import { escapeHtml, inlineToHtml } from '../inline.js';
import type { Block, Cell, Doc, ListItem, Section, TableBlock } from '../schema.js';
import { renderChart } from './chart.js';
import { renderDiagram } from './diagram.js';

export interface RenderBodyOptions {
  editable?: boolean;
}

type ResolvedLayout = 'stack' | 'split' | 'grid' | 'hero';

const CJK = /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef]/u;

function isCjk(value: string | undefined): boolean {
  return value !== undefined && CJK.test(value);
}

function normalizeSoftBreaks(value: string): string {
  const text = value.replace(/\r\n?/g, '\n');
  const chars = Array.from(text);
  let result = '';

  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index];
    if (char !== '\n') {
      result += char;
      continue;
    }

    let before = '';
    for (let cursor = result.length - 1; cursor >= 0; cursor -= 1) {
      if (!/\s/.test(result[cursor])) {
        before = result[cursor];
        break;
      }
    }

    let after = '';
    for (let cursor = index + 1; cursor < chars.length; cursor += 1) {
      if (!/\s/.test(chars[cursor])) {
        after = chars[cursor];
        break;
      }
    }

    if (!(isCjk(before) && isCjk(after))) {
      result += ' ';
    }
  }

  return result;
}

function inline(value: string): string {
  return inlineToHtml(normalizeSoftBreaks(value));
}

function attr(value: string): string {
  return escapeHtml(value);
}

function dataPath(path: string): string {
  return ` data-path="${attr(path)}"`;
}

function chartPath(html: string, path: string): string {
  const marker = '<figure class="ax-chart"';
  return html.startsWith(marker)
    ? `${marker}${dataPath(path)}${html.slice(marker.length)}`
    : html;
}

function editable(opts: RenderBodyOptions): string {
  return opts.editable === true ? ' contenteditable="true"' : '';
}

function blockId(block: Block): string {
  return block.id === undefined || block.id === '' ? '' : ` id="${attr(block.id)}"`;
}

function isVisual(block: Block): boolean {
  return block.t === 'chart' || block.t === 'table' || block.t === 'img' || block.t === 'diagram';
}

function isAutoVisual(block: Block): boolean {
  return block.t === 'chart' || block.t === 'img' || block.t === 'diagram';
}

function isAutoText(block: Block): boolean {
  return block.t === 'p' || block.t === 'list' || block.t === 'quote';
}

function resolveLayout(section: Section): ResolvedLayout {
  const layout = section.layout ?? 'auto';
  if (layout !== 'auto') {
    return layout;
  }

  const visuals = section.blocks.filter(isAutoVisual).length;
  const hasTable = section.blocks.some((block) => block.t === 'table');
  if (visuals === 1 && !hasTable && section.blocks.some(isAutoText)) {
    return 'split';
  }

  return 'stack';
}

function chartedTableIds(section: Section): Set<string> {
  const ids = new Set<string>();
  for (const block of section.blocks) {
    if (block.t === 'chart') {
      ids.add(block.from);
    }
  }
  return ids;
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

function resolveImageSrc(doc: Doc, src: string): string | null {
  if (src.startsWith('data:') || /^h(?:ttps):/i.test(src)) {
    return src;
  }
  if (!src.startsWith('asset:')) {
    return null;
  }

  const name = src.slice('asset:'.length);
  const assets = doc.assets;
  if (assets === undefined || !Object.prototype.hasOwnProperty.call(assets, name)) {
    return null;
  }

  const resolved = assets[name];
  if (typeof resolved !== 'string') {
    return null;
  }
  return resolved.startsWith('data:') || /^h(?:ttps):/i.test(resolved) ? resolved : null;
}

const LEDE_LIMIT = 320;

function isLedeSection(section: Section | undefined): section is Section {
  if (section === undefined || (section.heading !== undefined && section.heading !== '')) {
    return false;
  }
  if (section.blocks.length === 0 || section.blocks.some((block) => block.t !== 'p')) {
    return false;
  }
  const length = section.blocks.reduce(
    (total, block) => total + (block.t === 'p' ? Array.from(block.text).length : 0),
    0,
  );
  return length < LEDE_LIMIT;
}

function renderTitle(doc: Doc, opts: RenderBodyOptions, lede?: Section): string {
  const edit = editable(opts);
  const parts = [
    '<header class="ax-title ax-slide" data-slide="0">',
    `<h1${dataPath('/title')}${edit}>${inline(doc.title)}</h1>`,
  ];

  if (doc.subtitle !== undefined && doc.subtitle !== '') {
    parts.push(`<p class="ax-subtitle"${dataPath('/subtitle')}${edit}>${inline(doc.subtitle)}</p>`);
  }

  if (lede !== undefined) {
    lede.blocks.forEach((block, index) => {
      if (block.t === 'p') {
        parts.push(
          `<p class="ax-lede"${dataPath(`/sections/0/blocks/${index}/text`)}${edit}>${inline(
            block.text,
          )}</p>`,
        );
      }
    });
  }

  const meta: string[] = [];
  if (doc.meta?.author !== undefined && doc.meta.author !== '') {
    meta.push(`<span class="ax-meta-item"${dataPath('/meta/author')}${edit}>${inline(doc.meta.author)}</span>`);
  }
  if (doc.meta?.date !== undefined && doc.meta.date !== '') {
    meta.push(`<span class="ax-meta-item"${dataPath('/meta/date')}${edit}>${inline(doc.meta.date)}</span>`);
  }
  if (doc.meta?.source !== undefined && doc.meta.source !== '') {
    meta.push(`<span class="ax-meta-item"${dataPath('/meta/source')}${edit}>${inline(doc.meta.source)}</span>`);
  }
  if (meta.length > 0) {
    parts.push(`<p class="ax-meta">${meta.join('<span class="ax-meta-sep" aria-hidden="true"> · </span>')}</p>`);
  }

  parts.push('</header>');
  return parts.join('');
}

const TEMPORAL_HEADER = /(^|[^a-z])(year|years|month|months|date|time|period|quarter|week|day|id)([^a-z]|$)/i;
const TEMPORAL_HEADER_CJK = /年|月|日|日期|时间|季度|周|序号|编号/;

function isTemporalHeader(header: string): boolean {
  const value = header.trim();
  return TEMPORAL_HEADER.test(value) || TEMPORAL_HEADER_CJK.test(value);
}

function chartXColumns(doc: Doc, table: TableBlock): Set<string> {
  const columns = new Set<string>();
  for (const section of doc.sections) {
    for (const block of section.blocks) {
      if (block.t === 'chart' && block.from === table.id) {
        columns.add(block.x);
      }
    }
  }
  return columns;
}

function isNumericColumn(block: TableBlock, index: number, chartX: Set<string>): boolean {
  const col = block.cols[index] ?? '';
  if (chartX.has(col)) {
    return false;
  }
  if (index === 0 && isTemporalHeader(col)) {
    return false;
  }
  let seen = false;
  for (const row of block.rows) {
    const cell = row[index];
    if (cell === null || cell === '') {
      continue;
    }
    if (typeof cell !== 'number') {
      return false;
    }
    seen = true;
  }
  return seen;
}

function renderCell(cell: Cell, path: string, numeric: boolean, opts: RenderBodyOptions): string {
  const text = cell === null ? '' : String(cell);
  return `<td${numeric ? ' class="num"' : ''}${dataPath(path)}${editable(opts)}>${escapeHtml(text)}</td>`;
}

function renderTable(
  doc: Doc,
  block: TableBlock,
  path: string,
  opts: RenderBodyOptions,
  compact: boolean,
  charted: boolean,
): string {
  const edit = editable(opts);
  const chartX = chartXColumns(doc, block);
  const numeric = block.cols.map((_col, index) => isNumericColumn(block, index, chartX));
  const head = block.cols
    .map(
      (col, index) =>
        `<th scope="col"${numeric[index] ? ' class="num"' : ''}${dataPath(`${path}/cols/${index}`)}${edit}>${inline(col)}</th>`,
    )
    .join('');
  const truncated = block.rows.length > 12;
  const body = block.rows
    .map((row, rowIndex) => {
      const rest = truncated && rowIndex >= 8 ? ' class="ax-rest"' : '';
      return `<tr${rest}>${row
        .map((cell, cellIndex) =>
          renderCell(cell, `${path}/rows/${rowIndex}/${cellIndex}`, numeric[cellIndex] === true, opts),
        )
        .join('')}</tr>`;
    })
    .join('');
  const caption =
    block.caption === undefined || block.caption === ''
      ? ''
      : `<caption${dataPath(`${path}/caption`)}${edit}>${inline(block.caption)}</caption>`;
  const id = block.id === '' ? '' : ` id="${attr(block.id)}"`;
  const chinese = doc.lang?.toLowerCase().startsWith('zh') === true;
  const more = truncated
    ? `<details class="ax-more"><summary>${
        chinese ? `展开全部 ${block.rows.length} 行` : `Show all ${block.rows.length} rows`
      }</summary></details>`
    : '';
  const deckLimit = compact ? 4 : 6;
  const hiddenRows = block.rows.length - deckLimit;
  const deckMore =
    hiddenRows > 0
      ? `<p class="ax-deck-more">${chinese ? `还有 ${hiddenRows} 行` : `+ ${hiddenRows} more rows`}</p>`
      : '';

  const chartedAttr = charted ? ' data-charted' : '';
  return `<div class="ax-table-wrap"${chartedAttr} data-table-path="${attr(path)}"><table${id}>${caption}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${more}${deckMore}</div>`;
}

function renderListItems(
  items: ListItem[],
  path: string,
  ordered: boolean,
  opts: RenderBodyOptions,
): string {
  const edit = editable(opts);
  const nestedTag = ordered ? 'ol' : 'ul';
  return items
    .map((item, index) => {
      if (typeof item === 'string') {
        return `<li${dataPath(`${path}/items/${index}`)}${edit}>${inline(item)}</li>`;
      }
      const nested = item.items
        .map(
          (child, childIndex) =>
            `<li${dataPath(`${path}/items/${index}/items/${childIndex}`)}${edit}>${inline(child)}</li>`,
        )
        .join('');
      return `<li><span${dataPath(`${path}/items/${index}/text`)}${edit}>${inline(
        item.text,
      )}</span><${nestedTag} class="ax-sublist">${nested}</${nestedTag}></li>`;
    })
    .join('');
}

const CALLOUT_LABELS = {
  info: { en: 'Note', zh: '提示' },
  tip: { en: 'Tip', zh: '建议' },
  warn: { en: 'Warning', zh: '注意' },
} as const;

function renderBlock(
  doc: Doc,
  block: Block,
  sectionIndex: number,
  blockIndex: number,
  opts: RenderBodyOptions,
  compactTables: boolean,
  chartedIds: ReadonlySet<string>,
): string {
  const path = `/sections/${sectionIndex}/blocks/${blockIndex}`;
  const edit = editable(opts);

  switch (block.t) {
    case 'p':
      return `<p${dataPath(`${path}/text`)}${edit}>${inline(block.text)}</p>`;

    case 'h': {
      const level = block.level ?? 3;
      return `<h${level}${dataPath(`${path}/text`)}${edit}>${inline(block.text)}</h${level}>`;
    }

    case 'list': {
      const ordered = block.ordered === true;
      const tag = ordered ? 'ol' : 'ul';
      return `<${tag}${blockId(block)}>${renderListItems(block.items, path, ordered, opts)}</${tag}>`;
    }

    case 'quote': {
      const cite =
        block.cite === undefined || block.cite === ''
          ? ''
          : `<footer class="ax-cite"${dataPath(`${path}/cite`)}${edit}><cite>${inline(block.cite)}</cite></footer>`;
      return `<blockquote${blockId(block)}><p${dataPath(`${path}/text`)}${edit}>${inline(block.text)}</p>${cite}</blockquote>`;
    }

    case 'callout': {
      const tone = block.tone ?? 'info';
      const chinese = doc.lang?.toLowerCase().startsWith('zh') === true;
      const labels = CALLOUT_LABELS[tone] ?? CALLOUT_LABELS.info;
      const label = labels[chinese ? 'zh' : 'en'];
      return `<div class="ax-callout" data-tone="${attr(tone)}"${blockId(
        block,
      )}><span class="ax-callout-label">${label}</span><p${dataPath(`${path}/text`)}${edit}>${inline(
        block.text,
      )}</p></div>`;
    }

    case 'code': {
      const codeClass = block.lang === undefined || block.lang === '' ? '' : ` class="language-${attr(block.lang)}"`;
      return `<pre class="ax-code"${blockId(block)}><code${codeClass}${dataPath(`${path}/text`)}${edit}>${escapeHtml(
        block.text,
      )}</code></pre>`;
    }

    case 'img': {
      const src = resolveImageSrc(doc, block.src);
      if (src === null) {
        return '';
      }
      const alt = block.alt ?? '';
      const loading = /^h(?:ttps):/i.test(src) ? ' loading="lazy"' : '';
      const caption =
        block.caption === undefined || block.caption === ''
          ? ''
          : `<figcaption${dataPath(`${path}/caption`)}${edit}>${inline(block.caption)}</figcaption>`;
      return `<figure class="ax-img"${blockId(block)}><img src="${attr(src)}" alt="${attr(alt)}"${loading}>${caption}</figure>`;
    }

    case 'table':
      return renderTable(doc, block, path, opts, compactTables, chartedIds.has(block.id));

    case 'chart': {
      const table = findTable(doc, block.from);
      if (table === undefined) {
        return '';
      }
      return chartPath(renderChart(block, table, { lang: doc.lang }), path);
    }

    case 'stat': {
      const stat = resolveStat(doc, block);
      const valuePath = block.value === undefined ? '' : `${path}/value`;
      const valueAttributes = block.value === undefined ? '' : `${dataPath(valuePath)}${edit}`;
      const labelClass = isCjk(block.label) ? 'ax-stat-label' : 'ax-stat-label ax-latin';
      const direction =
        block.sign === true && stat.value !== null && stat.value !== 0
          ? stat.value > 0
            ? ' ax-stat-up'
            : ' ax-stat-down'
          : '';
      return `<div class="ax-stat"${blockId(block)}><span class="${labelClass}"${dataPath(
        `${path}/label`,
      )}${edit}>${inline(block.label)}</span><span class="ax-stat-value${direction}"${valueAttributes}>${escapeHtml(
        stat.text,
      )}</span></div>`;
    }

    case 'diagram':
      return renderDiagram(block.text);

    case 'divider':
      return `<hr${blockId(block)}>`;

    default:
      return '';
  }
}

interface IndexedBlock {
  block: Block;
  index: number;
}

function renderBlocks(
  doc: Doc,
  blocks: IndexedBlock[],
  sectionIndex: number,
  opts: RenderBodyOptions,
  compactTables: boolean,
  chartedIds: ReadonlySet<string>,
): string {
  const parts: string[] = [];
  let index = 0;
  while (index < blocks.length) {
    if (blocks[index].block.t !== 'stat') {
      parts.push(
        renderBlock(
          doc,
          blocks[index].block,
          sectionIndex,
          blocks[index].index,
          opts,
          compactTables,
          chartedIds,
        ),
      );
      index += 1;
      continue;
    }
    let end = index;
    while (end < blocks.length && blocks[end].block.t === 'stat') {
      end += 1;
    }
    const cards = blocks
      .slice(index, end)
      .map((entry) =>
        renderBlock(doc, entry.block, sectionIndex, entry.index, opts, compactTables, chartedIds),
      )
      .join('');
    parts.push(`<div class="ax-stats">${cards}</div>`);
    index = end;
  }
  return parts.join('');
}

function renderSection(
  doc: Doc,
  section: Section,
  sectionIndex: number,
  opts: RenderBodyOptions,
  deckSlide: boolean,
): string {
  const edit = editable(opts);
  const path = `/sections/${sectionIndex}`;
  const layout = resolveLayout(section);
  const compactTables =
    section.blocks.some((block) => block.t === 'chart') &&
    section.blocks.some((block) => block.t === 'table');
  const chartedIds = chartedTableIds(section);
  const classes = `ax-section${deckSlide ? ' ax-slide' : ''} ax-l-${layout}${
    compactTables ? ' ax-has-chart-table' : ''
  }`;
  const parts = [
    `<section class="${classes}" id="${attr(section.id)}" data-sid="${attr(section.id)}">`,
  ];

  if (section.heading !== undefined && section.heading !== '') {
    parts.push(`<h2${dataPath(`${path}/heading`)}${edit}>${inline(section.heading)}</h2>`);
  }

  const entries: IndexedBlock[] = section.blocks.map((block, index) => ({ block, index }));
  if (layout === 'split') {
    const visual = entries.find((entry) => isVisual(entry.block));
    const text = entries.filter((entry) => entry !== visual);
    parts.push(
      `<div class="ax-split-text">${renderBlocks(
        doc,
        text,
        sectionIndex,
        opts,
        compactTables,
        chartedIds,
      )}</div>`,
    );
    if (visual !== undefined) {
      parts.push(
        `<div class="ax-split-visual">${renderBlock(
          doc,
          visual.block,
          sectionIndex,
          visual.index,
          opts,
          compactTables,
          chartedIds,
        )}</div>`,
      );
    }
  } else {
    parts.push(renderBlocks(doc, entries, sectionIndex, opts, compactTables, chartedIds));
  }

  if (section.notes !== undefined && section.notes !== '') {
    parts.push(`<aside class="ax-notes" hidden>${inline(section.notes)}</aside>`);
  }

  parts.push('</section>');
  return parts.join('');
}

export function renderBody(doc: Doc, opts: RenderBodyOptions = {}): string {
  const articleClass = opts.editable === true ? 'ax-doc ax-editing' : 'ax-doc';
  const lede = isLedeSection(doc.sections[0]) ? doc.sections[0] : undefined;
  const parts = [`<article class="${articleClass}">`, renderTitle(doc, opts, lede)];

  doc.sections.forEach((section, index) => {
    parts.push(renderSection(doc, section, index, opts, index !== 0 || lede === undefined));
  });

  parts.push('</article>');
  return parts.join('');
}
