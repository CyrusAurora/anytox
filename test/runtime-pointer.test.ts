import { describe, expect, it } from 'vitest';
import { getAt, moveItem, removeAt, setAt } from '../src/runtime/pointer.js';

const sample = {
  title: 'Doc',
  items: ['a', 'b', 'c'],
  map: { 'a/b': 1, 'm~n': 2 },
  nested: { value: 1, list: [{ x: 1 }, { x: 2 }] },
};

describe('getAt', () => {
  it('reads the root and nested values', () => {
    expect(getAt(sample, '')).toBe(sample);
    expect(getAt(sample, '/title')).toBe('Doc');
    expect(getAt(sample, '/items/1')).toBe('b');
    expect(getAt(sample, '/nested/list/1/x')).toBe(2);
  });

  it('decodes ~0 and ~1 escapes', () => {
    expect(getAt(sample, '/map/a~1b')).toBe(1);
    expect(getAt(sample, '/map/m~0n')).toBe(2);
  });

  it('returns undefined for missing paths', () => {
    expect(getAt(sample, '/missing')).toBeUndefined();
    expect(getAt(sample, '/items/9')).toBeUndefined();
    expect(getAt(sample, '/title/x')).toBeUndefined();
  });
});

describe('setAt', () => {
  it('returns a new root without mutating the original', () => {
    const next = setAt(sample, '/title', 'New');
    expect(next).not.toBe(sample);
    expect(next.title).toBe('New');
    expect(sample.title).toBe('Doc');
  });

  it('copies only along the path', () => {
    const next = setAt(sample, '/nested/value', 2);
    expect(next.nested).not.toBe(sample.nested);
    expect(next.nested.list).toBe(sample.nested.list);
    expect(next.items).toBe(sample.items);
    expect(next.nested.value).toBe(2);
    expect(sample.nested.value).toBe(1);
  });

  it('updates arrays immutably', () => {
    const next = setAt(sample, '/items/1', 'B');
    expect(next.items).toEqual(['a', 'B', 'c']);
    expect(sample.items).toEqual(['a', 'b', 'c']);
  });

  it('creates missing containers', () => {
    const next = setAt({}, '/new/0/value', 5);
    expect(next).toEqual({ new: [{ value: 5 }] });
  });

  it('replaces the root for an empty pointer', () => {
    expect(setAt(sample, '', { replaced: true })).toEqual({ replaced: true });
  });
});

describe('removeAt', () => {
  it('removes object keys and array items immutably', () => {
    const noTitle = removeAt(sample, '/title');
    expect(noTitle).not.toHaveProperty('title');
    expect(sample).toHaveProperty('title');

    const noItem = removeAt(sample, '/items/1');
    expect(noItem.items).toEqual(['a', 'c']);
    expect(sample.items).toEqual(['a', 'b', 'c']);
  });

  it('leaves the object unchanged for missing paths', () => {
    expect(removeAt(sample, '/missing')).toBe(sample);
  });
});

describe('moveItem', () => {
  it('moves an item to a new index immutably', () => {
    const next = moveItem(sample, '/items', 0, 2);
    expect(next.items).toEqual(['b', 'c', 'a']);
    expect(sample.items).toEqual(['a', 'b', 'c']);
  });

  it('moves an item backwards', () => {
    expect(moveItem(sample, '/items', 2, 0).items).toEqual(['c', 'a', 'b']);
  });

  it('throws for invalid array pointers and indexes', () => {
    expect(() => moveItem(sample, '/title', 0, 1)).toThrow();
    expect(() => moveItem(sample, '/items', 0, 9)).toThrow();
  });
});
