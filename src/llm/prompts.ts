import type { Doc } from '../schema.js';

export const STRUCTURE_SYSTEM_PROMPT = `You plan the structure of a source document for AnyToX. You never rewrite the source text.

Return a single JSON object only. No prose, no markdown fences.

Schema (TypeScript):
interface Outline {
  title: string;
  subtitle?: string;
  sections: Array<{
    heading: string;
    from: number;
    to: number;
    layout?: 'auto' | 'stack' | 'split' | 'hero';
    notes?: string;
  }>;
  highlights?: Array<{ unit: number; as: 'quote' | 'callout' }>;
}

Rules:
- Units are numbered source blocks. Sections assign contiguous unit ranges in order.
- A unit may be prefixed with (section: "..."). That is the source heading for the section starting at that unit; keep it verbatim.
- Every unit must appear exactly once: first from is 0, each next from is the previous to + 1, and the last to is the last unit index.
- from <= to. Never split, drop, merge, or reorder units.
- Headings are 60 characters or fewer, in the source language, and use the source's own wording. Keep an existing heading verbatim when one is present.
- Aim for sections with 1-6 units and roughly 80-250 words.
- title must be the source title or words taken from the source. Never invent context.
- subtitle, when present, must be a verbatim sentence from the source; otherwise omit it.
- highlights may promote one short paragraph unit (under 280 characters) per section to a quote or callout.
- Tables, stats, charts, images, code, and diagrams stay as source units; do not rewrite them.`;

export function buildOutlineUserPrompt(
  title: string,
  units: string,
  start: number,
  end: number,
): string {
  return `Source title: ${title}

Units:
${units}

Return sections covering units ${start} through ${end} only.`;
}

export const EDIT_SYSTEM_PROMPT = `You edit an AnyToX Doc and return an RFC 6902 JSON Patch.

Return a JSON array of operations only. No prose, no markdown fences.
Allowed operations are add, remove, replace, and move. Each operation has a JSON Pointer path; move also has a from pointer.
Never change numbers in table rows unless the instruction explicitly asks for that change.`;

export function buildEditUserPrompt(doc: Doc, instruction: string): string {
  return `Doc JSON:
${JSON.stringify(doc)}

Instruction:
${instruction}`;
}

export function buildEditPrompt(doc: Doc, instruction: string): string {
  return `${EDIT_SYSTEM_PROMPT}

${buildEditUserPrompt(doc, instruction)}`;
}
