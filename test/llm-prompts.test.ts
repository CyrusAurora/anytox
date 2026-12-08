import { describe, expect, it } from 'vitest';
import {
  buildEditPrompt,
  buildOutlineUserPrompt,
  EDIT_SYSTEM_PROMPT,
  STRUCTURE_SYSTEM_PROMPT,
} from '../src/llm/prompts.js';
import type { Doc } from '../src/schema.js';

const doc: Doc = { v: 1, title: 'T', sections: [] };

describe('prompts', () => {
  it('describes the outline schema and source-fidelity rules', () => {
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('interface Outline');
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('title must be the source title');
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('verbatim sentence from the source');
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('Never split, drop, merge, or reorder units');
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('Keep an existing heading verbatim');
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('60 characters or fewer');
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('1-6 units');
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('under 280 characters');
    expect(STRUCTURE_SYSTEM_PROMPT).toContain('source language');
  });

  it('builds a unit view prompt with the title and chunk range', () => {
    const prompt = buildOutlineUserPrompt('Source Title', '[0] p: First\n[1] p: Second', 0, 1);
    expect(prompt).toContain('Source title: Source Title');
    expect(prompt).toContain('[0] p: First');
    expect(prompt).toContain('[1] p: Second');
    expect(prompt).toContain('covering units 0 through 1');
  });

  it('asks for a JSON Patch and includes the doc and instruction', () => {
    const prompt = buildEditPrompt(doc, 'Rename the title');
    expect(EDIT_SYSTEM_PROMPT).toContain('RFC 6902');
    expect(prompt).toContain(JSON.stringify(doc));
    expect(prompt).toContain('Rename the title');
    expect(prompt).toContain('Never change numbers in table rows');
  });
});
