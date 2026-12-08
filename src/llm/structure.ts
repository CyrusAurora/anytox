import { chat } from './client.js';
import type { ChatMessage, ChatUsage } from './client.js';
import { STRUCTURE_SYSTEM_PROMPT, buildOutlineUserPrompt } from './prompts.js';
import { importAny } from '../import/index.js';
import type { Block, Doc, Issue, ListItem, Section } from '../schema.js';

export interface StructureConfig {
  baseURL: string;
  apiKey: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface StructureInput {
  text: string;
  name?: string;
  assets?: Record<string, string>;
}

export interface StructureResult {
  doc: Doc;
  attempts: number;
  usage?: ChatUsage;
  fallback?: boolean;
}

type OutlineLayout = 'auto' | 'stack' | 'split' | 'hero';
type HighlightKind = 'quote' | 'callout';

interface OutlineSection {
  heading: string;
  from: number;
  to: number;
  layout?: OutlineLayout;
  notes?: string;
}

interface OutlineHighlight {
  unit: number;
  as: HighlightKind;
}

interface Outline {
  title: string;
  subtitle?: string;
  sections: OutlineSection[];
  highlights: OutlineHighlight[];
}

interface SourceUnit {
  block: Block;
  before: Block[];
  after: Block[];
  sourceHeading?: string;
}

interface UsageState {
  attempts: number;
  usage: ChatUsage;
}

const CHUNK_SIZE = 400;
const TEXT_LIMIT = 160;
const HEADING_LIMIT = 60;
const HIGHLIGHT_LIMIT = 280;

const UNIT_TYPES = new Set<Block['t']>([
  'p',
  'list',
  'quote',
  'code',
  'table',
  'img',
  'diagram',
  'callout',
  'h',
]);

const OUTLINE_LAYOUTS: readonly OutlineLayout[] = ['auto', 'stack', 'split', 'hero'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integer(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

function isUnitBlock(block: Block): boolean {
  return UNIT_TYPES.has(block.t);
}

function listItemText(item: ListItem): string {
  if (typeof item === 'string') return item;
  return [item.text, ...item.items].join(' ');
}

function unitText(block: Block): string {
  switch (block.t) {
    case 'p':
    case 'quote':
    case 'callout':
    case 'code':
    case 'h':
    case 'diagram':
      return block.text;
    case 'list':
      return block.items.map(listItemText).join('; ');
    default:
      return '';
  }
}

function compactText(block: Block): string {
  if (block.t === 'table') {
    return `table cols: ${block.cols.join(', ')}, ${block.rows.length} rows`;
  }
  if (block.t === 'img') {
    return `image: ${block.alt ?? block.caption ?? ''}`;
  }
  return Array.from(unitText(block)).slice(0, TEXT_LIMIT).join('');
}

function buildUnits(doc: Doc): SourceUnit[] {
  const units: SourceUnit[] = [];
  let pending: Block[] = [];

  for (const section of doc.sections) {
    const heading = section.heading;
    let headingPending = heading !== undefined && heading.trim() !== '';

    for (const block of section.blocks) {
      if (isUnitBlock(block)) {
        const unit: SourceUnit = { block, before: pending, after: [] };
        if (headingPending) {
          unit.sourceHeading = heading;
          headingPending = false;
        }
        units.push(unit);
        pending = [];
      } else {
        pending.push(block);
      }
    }
  }

  if (pending.length > 0 && units.length > 0) {
    units[units.length - 1].after.push(...pending);
  }

  return units;
}

function unitLines(units: SourceUnit[], start: number, end: number): string {
  const lines: string[] = [];
  for (let index = start; index <= end; index += 1) {
    const unit = units[index];
    const marker =
      unit.sourceHeading !== undefined ? ` (section: ${JSON.stringify(unit.sourceHeading)})` : '';
    lines.push(`[${index}]${marker} ${unit.block.t}: ${compactText(unit.block)}`);
  }
  return lines.join('\n');
}

function addUsage(total: ChatUsage, next?: ChatUsage): ChatUsage {
  const sum = (key: keyof ChatUsage): number | undefined => {
    const left = total[key];
    const right = next?.[key];
    if (left === undefined && right === undefined) return undefined;
    return (left ?? 0) + (right ?? 0);
  };

  return {
    promptTokens: sum('promptTokens'),
    completionTokens: sum('completionTokens'),
    totalTokens: sum('totalTokens'),
  };
}

function hasUsage(usage: ChatUsage): boolean {
  return (
    usage.promptTokens !== undefined ||
    usage.completionTokens !== undefined ||
    usage.totalTokens !== undefined
  );
}

function parseOutline(value: unknown): { outline?: Outline; issues: Issue[] } {
  if (!isRecord(value)) {
    return { issues: [{ path: '', message: 'Outline must be a JSON object' }] };
  }

  const issues: Issue[] = [];
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  if (title === '') {
    issues.push({ path: '/title', message: 'title must be a non-empty string' });
  }

  let subtitle: string | undefined;
  if (value.subtitle !== undefined) {
    if (typeof value.subtitle !== 'string') {
      issues.push({ path: '/subtitle', message: 'subtitle must be a string' });
    } else if (value.subtitle.trim() !== '') {
      subtitle = value.subtitle.trim();
    }
  }

  const sections: OutlineSection[] = [];
  if (!Array.isArray(value.sections)) {
    issues.push({ path: '/sections', message: 'sections must be an array' });
  } else {
    value.sections.forEach((entry, index) => {
      const path = `/sections/${index}`;
      if (!isRecord(entry)) {
        issues.push({ path, message: 'Section must be an object' });
        return;
      }

      const heading = typeof entry.heading === 'string' ? entry.heading.trim() : '';
      if (heading === '') {
        issues.push({ path: `${path}/heading`, message: 'heading must be a non-empty string' });
      }

      const from = integer(entry.from);
      const to = integer(entry.to);
      if (from === undefined) {
        issues.push({ path: `${path}/from`, message: 'from must be an integer' });
      }
      if (to === undefined) {
        issues.push({ path: `${path}/to`, message: 'to must be an integer' });
      }
      if (from === undefined || to === undefined) return;

      const section: OutlineSection = { heading, from, to };
      if (entry.layout !== undefined) {
        if (typeof entry.layout === 'string' && (OUTLINE_LAYOUTS as readonly string[]).includes(entry.layout)) {
          section.layout = entry.layout as OutlineLayout;
        } else {
          issues.push({ path: `${path}/layout`, message: 'layout must be auto, stack, split, or hero' });
        }
      }
      if (entry.notes !== undefined) {
        if (typeof entry.notes === 'string') {
          section.notes = entry.notes;
        } else {
          issues.push({ path: `${path}/notes`, message: 'notes must be a string' });
        }
      }
      sections.push(section);
    });
  }

  const highlights: OutlineHighlight[] = [];
  if (value.highlights !== undefined) {
    if (!Array.isArray(value.highlights)) {
      issues.push({ path: '/highlights', message: 'highlights must be an array' });
    } else {
      value.highlights.forEach((entry, index) => {
        const path = `/highlights/${index}`;
        if (!isRecord(entry)) {
          issues.push({ path, message: 'Highlight must be an object' });
          return;
        }

        const unit = integer(entry.unit);
        if (unit === undefined) {
          issues.push({ path: `${path}/unit`, message: 'unit must be an integer' });
          return;
        }
        if (entry.as !== 'quote' && entry.as !== 'callout') {
          issues.push({ path: `${path}/as`, message: 'as must be quote or callout' });
          return;
        }
        highlights.push({ unit, as: entry.as });
      });
    }
  }

  if (issues.length > 0) return { issues };
  return { outline: { title, ...(subtitle !== undefined ? { subtitle } : {}), sections, highlights }, issues: [] };
}

function validateOutlineRange(outline: Outline, start: number, end: number): Issue[] {
  const issues: Issue[] = [];
  const { sections } = outline;

  if (sections.length === 0) {
    issues.push({ path: '/sections', message: `sections must cover units ${start} through ${end}` });
  } else {
    let expected = start;
    sections.forEach((section, index) => {
      const path = `/sections/${index}`;
      if (section.from !== expected) {
        issues.push({ path: `${path}/from`, message: `expected ${expected}, got ${section.from}` });
      }
      if (section.to < section.from) {
        issues.push({ path: `${path}/to`, message: 'to must be greater than or equal to from' });
      }
      if (section.from < start || section.to > end) {
        issues.push({ path, message: `range must stay within units ${start}..${end}` });
      }
      if (Array.from(section.heading).length > HEADING_LIMIT) {
        issues.push({ path: `${path}/heading`, message: `heading must be ${HEADING_LIMIT} characters or fewer` });
      }
      expected = section.to + 1;
    });

    const last = sections[sections.length - 1];
    if (last.to !== end) {
      issues.push({ path: `/sections/${sections.length - 1}/to`, message: `last section must end at unit ${end}` });
    }
  }

  outline.highlights.forEach((highlight, index) => {
    if (highlight.unit < start || highlight.unit > end) {
      issues.push({ path: `/highlights/${index}/unit`, message: `unit must be within units ${start}..${end}` });
    }
  });

  return issues;
}

function repairPrompt(issues: Issue[]): string {
  const lines = issues.map((issue) => `- ${issue.path || '/'}: ${issue.message}`);
  return `The previous outline failed validation. Return the complete corrected outline JSON only.\n\nIssues:\n${lines.join('\n')}`;
}

async function askOutline(
  messages: ChatMessage[],
  cfg: StructureConfig,
  state: UsageState,
): Promise<{ text: string; outline?: Outline; issues: Issue[] }> {
  state.attempts += 1;
  const reply = await chat({
    baseURL: cfg.baseURL,
    apiKey: cfg.apiKey,
    model: cfg.model,
    messages,
    temperature: cfg.temperature ?? 0.2,
    maxTokens: cfg.maxTokens,
    signal: cfg.signal,
    jsonMode: true,
  });
  state.usage = addUsage(state.usage, reply.usage);

  let parsed: unknown;
  try {
    parsed = JSON.parse(reply.text) as unknown;
  } catch {
    return { text: reply.text, issues: [{ path: '', message: 'Model output was not valid JSON' }] };
  }

  return { text: reply.text, ...parseOutline(parsed) };
}

interface OutlineReply {
  outline?: Outline;
  issues: Issue[];
}

async function outlineChunk(
  units: SourceUnit[],
  start: number,
  end: number,
  title: string,
  cfg: StructureConfig,
  state: UsageState,
): Promise<OutlineReply> {
  const messages: ChatMessage[] = [
    { role: 'system', content: STRUCTURE_SYSTEM_PROMPT },
    { role: 'user', content: buildOutlineUserPrompt(title, unitLines(units, start, end), start, end) },
  ];

  const evaluate = (reply: { outline?: Outline; issues: Issue[] }): OutlineReply => {
    if (reply.outline === undefined) return { issues: reply.issues };
    const issues = validateOutlineRange(reply.outline, start, end);
    return issues.length === 0 ? { outline: reply.outline, issues: [] } : { issues };
  };

  const first = await askOutline(messages, cfg, state);
  const firstResult = evaluate(first);
  if (firstResult.outline !== undefined) return firstResult;

  messages.push({ role: 'assistant', content: first.text });
  messages.push({ role: 'user', content: repairPrompt(firstResult.issues) });

  const second = await askOutline(messages, cfg, state);
  const secondResult = evaluate(second);
  if (secondResult.outline !== undefined) return secondResult;

  return { issues: secondResult.issues };
}

function selectHighlights(outline: Outline): Map<number, HighlightKind> {
  const selected = new Map<number, HighlightKind>();
  const usedSections = new Set<number>();

  for (const highlight of outline.highlights) {
    const sectionIndex = outline.sections.findIndex(
      (section) => highlight.unit >= section.from && highlight.unit <= section.to,
    );
    if (sectionIndex === -1 || usedSections.has(sectionIndex)) continue;
    usedSections.add(sectionIndex);
    selected.set(highlight.unit, highlight.as);
  }

  return selected;
}

function sectionTextLength(blocks: Block[]): number {
  return blocks.reduce((total, block) => total + Array.from(unitText(block)).length, 0);
}

function resolveSectionLayout(layout: OutlineLayout, blocks: Block[]): OutlineLayout {
  if (layout !== 'hero') {
    return layout;
  }
  return blocks.length <= 2 && sectionTextLength(blocks) < 300 ? 'hero' : 'auto';
}

function hasSourceHeadings(units: SourceUnit[]): boolean {
  return units.some((unit) => unit.sourceHeading !== undefined);
}

function assembleDoc(
  doc: Doc,
  units: SourceUnit[],
  outline: Outline,
  keepSourceTitle: boolean,
): Doc {
  const headings = outline.sections.map((section) => {
    const sourceHeading = units[section.from]?.sourceHeading;
    return sourceHeading !== undefined && sourceHeading.trim() !== ''
      ? sourceHeading
      : section.heading.trim();
  });
  const headingSet = new Set(headings);
  const highlights = selectHighlights(outline);

  const sections: Section[] = outline.sections.map((section, index) => {
    const blocks: Block[] = [];

    for (let unitIndex = section.from; unitIndex <= section.to; unitIndex += 1) {
      const unit = units[unitIndex];
      if (unit === undefined) continue;

      blocks.push(...unit.before);
      const highlight = highlights.get(unitIndex);
      const block = unit.block;
      const isDuplicateHeading = block.t === 'h' && headingSet.has(block.text.trim());

      if (!isDuplicateHeading) {
        if (
          highlight !== undefined &&
          block.t === 'p' &&
          Array.from(block.text).length < HIGHLIGHT_LIMIT
        ) {
          blocks.push(
            highlight === 'quote'
              ? { t: 'quote', text: block.text }
              : { t: 'callout', text: block.text },
          );
        } else {
          blocks.push(block);
        }
      }
      blocks.push(...unit.after);
    }

    const next: Section = { id: `s${index + 1}`, blocks };
    // A leading run the author left without a heading stays headingless (it reads as the lede).
    const leadingUntitled =
      index === 0 && units[section.from]?.sourceHeading === undefined && hasSourceHeadings(units);
    if (!leadingUntitled) next.heading = headings[index];
    if (section.layout !== undefined) next.layout = resolveSectionLayout(section.layout, blocks);
    if (section.notes !== undefined) next.notes = section.notes;
    return next;
  });

  const result: Doc = {
    ...doc,
    title: keepSourceTitle ? doc.title : outline.title,
    sections,
  };
  const subtitle = doc.subtitle ?? outline.subtitle;
  if (subtitle !== undefined) {
    result.subtitle = subtitle;
  } else {
    delete result.subtitle;
  }
  return result;
}

function fileNameTitle(name?: string): string | undefined {
  if (name === undefined) return undefined;
  const base = (name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]+$/, '').trim();
  return base === '' ? undefined : base;
}

function hasDocumentTitle(title: string, name?: string): boolean {
  const value = title.trim();
  if (value === '') return false;
  const fallback = fileNameTitle(name);
  return fallback === undefined || value !== fallback;
}

async function sourceHasDocumentTitle(doc: Doc, sourceText: string): Promise<boolean> {
  if (doc.title.trim() === '') return false;
  try {
    const imported = await importAny({ text: sourceText });
    return imported.title.trim() !== '' && imported.title === doc.title;
  } catch {
    return doc.title.trim() !== '' && doc.title !== 'Untitled';
  }
}

async function structureDoc(
  deterministic: Doc,
  cfg: StructureConfig,
  keepSourceTitle: boolean,
): Promise<StructureResult> {
  const units = buildUnits(deterministic);
  if (units.length === 0) {
    return { doc: deterministic, attempts: 0 };
  }

  const state: UsageState = { attempts: 0, usage: {} };
  const sections: OutlineSection[] = [];
  const highlights: OutlineHighlight[] = [];
  let title: string | undefined;
  let subtitle: string | undefined;

  for (let start = 0; start < units.length; start += CHUNK_SIZE) {
    const end = Math.min(start + CHUNK_SIZE - 1, units.length - 1);
    const chunk = await outlineChunk(units, start, end, deterministic.title, cfg, state);

    if (chunk.outline === undefined) {
      return {
        doc: deterministic,
        attempts: state.attempts,
        ...(hasUsage(state.usage) ? { usage: state.usage } : {}),
        fallback: true,
      };
    }

    if (title === undefined) {
      title = chunk.outline.title;
      subtitle = chunk.outline.subtitle;
    }
    sections.push(...chunk.outline.sections);
    highlights.push(...chunk.outline.highlights);
  }

  const outline: Outline = {
    title: title ?? deterministic.title,
    ...(subtitle !== undefined ? { subtitle } : {}),
    sections,
    highlights,
  };

  return {
    doc: assembleDoc(deterministic, units, outline, keepSourceTitle),
    attempts: state.attempts,
    ...(hasUsage(state.usage) ? { usage: state.usage } : {}),
  };
}

export async function structure(input: StructureInput, cfg: StructureConfig): Promise<StructureResult> {
  const deterministic = await importAny({ text: input.text, name: input.name });
  if (input.assets !== undefined && Object.keys(input.assets).length > 0) {
    deterministic.assets = { ...(deterministic.assets ?? {}), ...input.assets };
  }
  return structureDoc(deterministic, cfg, hasDocumentTitle(deterministic.title, input.name));
}

export async function aiStructure(
  doc: Doc,
  sourceText: string,
  cfg: StructureConfig,
): Promise<StructureResult> {
  const keepSourceTitle = await sourceHasDocumentTitle(doc, sourceText);
  if (buildUnits(doc).length > 0) {
    return structureDoc(doc, cfg, keepSourceTitle);
  }

  const deterministic = await importAny({ text: sourceText, name: doc.title });
  deterministic.assets = { ...(deterministic.assets ?? {}), ...(doc.assets ?? {}) };
  return structureDoc(deterministic, cfg, keepSourceTitle);
}
