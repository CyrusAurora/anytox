import { describe, expect, it, vi } from 'vitest';
import { createStore } from '../src/runtime/state.js';

describe('createStore', () => {
  it('starts clean with the initial value', () => {
    const store = createStore({ n: 0 });
    expect(store.get()).toEqual({ n: 0 });
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.dirty).toBe(false);
  });

  it('pushes history on set and clears redo', () => {
    const store = createStore({ n: 0 });
    store.set({ n: 1 }, { label: 'first' });
    store.set({ n: 2 }, { label: 'second' });

    expect(store.dirty).toBe(true);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);

    store.undo();
    expect(store.get()).toEqual({ n: 1 });
    expect(store.canRedo()).toBe(true);

    store.set({ n: 3 });
    expect(store.canRedo()).toBe(false);
    expect(store.get()).toEqual({ n: 3 });
  });

  it('undoes and redoes changes', () => {
    const store = createStore({ n: 0 });
    store.set({ n: 1 });
    store.set({ n: 2 });

    store.undo();
    store.undo();
    expect(store.get()).toEqual({ n: 0 });
    expect(store.canUndo()).toBe(false);

    store.redo();
    store.redo();
    expect(store.get()).toEqual({ n: 2 });
    expect(store.canRedo()).toBe(false);
  });

  it('caps history at 100 snapshots', () => {
    const store = createStore({ n: 0 });
    for (let index = 1; index <= 105; index += 1) {
      store.set({ n: index });
    }

    let undone = 0;
    while (store.canUndo()) {
      store.undo();
      undone += 1;
    }

    expect(undone).toBe(100);
    expect(store.get()).toEqual({ n: 5 });
  });

  it('resets dirty on markSaved and sets it again on change', () => {
    const store = createStore({ n: 0 });
    store.set({ n: 1 });
    expect(store.dirty).toBe(true);

    store.markSaved();
    expect(store.dirty).toBe(false);

    store.undo();
    expect(store.dirty).toBe(true);
  });

  it('notifies subscribers until they unsubscribe', () => {
    const store = createStore({ n: 0 });
    const seen: number[] = [];
    const unsubscribe = store.subscribe((doc) => seen.push(doc.n));

    store.set({ n: 1 });
    store.undo();
    expect(seen).toEqual([1, 0]);

    unsubscribe();
    store.redo();
    expect(seen).toEqual([1, 0]);
  });

  it('ignores undo and redo when history is empty', () => {
    const store = createStore({ n: 0 });
    const listener = vi.fn();
    store.subscribe(listener);

    store.undo();
    store.redo();

    expect(store.get()).toEqual({ n: 0 });
    expect(listener).not.toHaveBeenCalled();
  });
});
