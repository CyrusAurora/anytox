import { describe, expect, it } from 'vitest';
import { applyPatch, PatchError } from '../src/llm/patch.js';
import type { Doc } from '../src/schema.js';

function makeDoc(): Doc {
  return {
    v: 1,
    title: 'Original',
    sections: [
      {
        id: 's1',
        heading: 'One',
        blocks: [
          { t: 'p', text: 'First' },
          { t: 'p', text: 'Second' },
        ],
      },
      { id: 's2', blocks: [{ t: 'divider' }] },
    ],
    assets: { 'a/b~c': 'data:text/plain,x' },
  };
}

describe('applyPatch', () => {
  it('adds object members and inserts array elements immutably', () => {
    const doc = makeDoc();
    const next = applyPatch(doc, [
      { op: 'add', path: '/subtitle', value: 'Sub' },
      { op: 'add', path: '/sections/0/blocks/1', value: { t: 'p', text: 'Inserted' } },
    ]);

    expect(next).not.toBe(doc);
    expect(next.subtitle).toBe('Sub');
    expect(next.sections[0].blocks).toHaveLength(3);
    expect((next.sections[0].blocks[1] as { text: string }).text).toBe('Inserted');
    expect(doc.subtitle).toBeUndefined();
    expect(doc.sections[0].blocks).toHaveLength(2);
  });

  it('appends with the - token', () => {
    const doc = makeDoc();
    const next = applyPatch(doc, [
      { op: 'add', path: '/sections/-', value: { id: 's3', blocks: [] } },
      { op: 'add', path: '/sections/0/blocks/-', value: { t: 'p', text: 'Last' } },
    ]);

    expect(next.sections.map((section) => section.id)).toEqual(['s1', 's2', 's3']);
    expect((next.sections[0].blocks[2] as { text: string }).text).toBe('Last');
  });

  it('removes and replaces existing values', () => {
    const doc = makeDoc();
    const next = applyPatch(doc, [
      { op: 'replace', path: '/title', value: 'Updated' },
      { op: 'remove', path: '/sections/0/blocks/0' },
    ]);

    expect(next.title).toBe('Updated');
    expect(next.sections[0].blocks).toHaveLength(1);
    expect((next.sections[0].blocks[0] as { text: string }).text).toBe('Second');
    expect(doc.title).toBe('Original');
    expect(doc.sections[0].blocks).toHaveLength(2);
  });

  it('moves values by removing and then adding', () => {
    const doc = makeDoc();
    const next = applyPatch(doc, [
      { op: 'move', from: '/sections/0/blocks/0', path: '/sections/0/blocks/-' },
    ]);

    expect(next.sections[0].blocks).toHaveLength(2);
    expect((next.sections[0].blocks[0] as { text: string }).text).toBe('Second');
    expect((next.sections[0].blocks[1] as { text: string }).text).toBe('First');
  });

  it('resolves ~0 and ~1 escapes', () => {
    const doc = makeDoc();
    const replaced = applyPatch(doc, [
      { op: 'replace', path: '/assets/a~1b~0c', value: 'data:text/plain,y' },
    ]);
    expect(replaced.assets?.['a/b~c']).toBe('data:text/plain,y');

    const removed = applyPatch(doc, [{ op: 'remove', path: '/assets/a~1b~0c' }]);
    expect(removed.assets).toEqual({});
  });

  it('throws on invalid paths', () => {
    const doc = makeDoc();

    expect(() => applyPatch(doc, [{ op: 'remove', path: '/missing' }])).toThrow(PatchError);
    expect(() => applyPatch(doc, [{ op: 'remove', path: 'title' }])).toThrow(PatchError);
    expect(() => applyPatch(doc, [{ op: 'remove', path: '/sections/-' }])).toThrow(PatchError);
    expect(() =>
      applyPatch(doc, [{ op: 'add', path: '/sections/0/blocks/99', value: {} }]),
    ).toThrow(PatchError);
    expect(() => applyPatch(doc, [{ op: 'replace', path: '/nope', value: 1 }])).toThrow(PatchError);
    expect(() => applyPatch(doc, [{ op: 'remove', path: '/assets/a~2b' }])).toThrow(PatchError);
    expect(() =>
      applyPatch(doc, [{ op: 'move', from: '/sections/0', path: '/sections/0/blocks' }]),
    ).toThrow(PatchError);
  });
});
