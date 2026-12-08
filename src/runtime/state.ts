export interface SetOptions {
  label?: string;
}

export interface Store<T> {
  get(): T;
  set(next: T, options?: SetOptions): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  readonly dirty: boolean;
  markSaved(): void;
  subscribe(listener: (doc: T) => void): () => void;
}

const HISTORY_LIMIT = 100;

export function createStore<T>(initial: T): Store<T> {
  let current = initial;
  const past: T[] = [];
  const future: T[] = [];
  const listeners = new Set<(doc: T) => void>();
  let dirty = false;

  const notify = (): void => {
    for (const listener of listeners) {
      listener(current);
    }
  };

  const push = (stack: T[], value: T): void => {
    stack.push(value);
    if (stack.length > HISTORY_LIMIT) {
      stack.shift();
    }
  };

  return {
    get: () => current,

    set(next: T, _options?: SetOptions): void {
      push(past, current);
      current = next;
      future.length = 0;
      dirty = true;
      notify();
    },

    undo(): void {
      if (past.length === 0) {
        return;
      }
      const previous = past.pop() as T;
      push(future, current);
      current = previous;
      dirty = true;
      notify();
    },

    redo(): void {
      if (future.length === 0) {
        return;
      }
      const next = future.pop() as T;
      push(past, current);
      current = next;
      dirty = true;
      notify();
    },

    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,

    get dirty(): boolean {
      return dirty;
    },

    markSaved(): void {
      dirty = false;
    },

    subscribe(listener: (doc: T) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
