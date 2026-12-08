function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeSegment(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function tokens(pointer: string): string[] {
  if (pointer === '') {
    return [];
  }
  if (!pointer.startsWith('/')) {
    throw new Error(`Invalid JSON pointer: ${pointer}`);
  }
  return pointer.slice(1).split('/').map(decodeSegment);
}

function isIndexKey(key: string | undefined): boolean {
  return typeof key === 'string' && (key === '-' || /^(0|[1-9]\d*)$/.test(key));
}

function arrayIndex(key: string, length: number, allowEnd: boolean): number | undefined {
  const index = key === '-' ? length : Number(key);
  const max = allowEnd ? length : length - 1;
  if (!Number.isInteger(index) || index < 0 || index > max) {
    return undefined;
  }
  return index;
}

export function getAt(obj: unknown, pointer: string): unknown {
  let current = obj;
  for (const key of tokens(pointer)) {
    if (Array.isArray(current)) {
      const index = arrayIndex(key, current.length, false);
      if (index === undefined) {
        return undefined;
      }
      current = current[index];
    } else if (isObject(current)) {
      if (!Object.prototype.hasOwnProperty.call(current, key)) {
        return undefined;
      }
      current = current[key];
    } else {
      return undefined;
    }
  }
  return current;
}

function setValue(current: unknown, keys: string[], value: unknown): unknown {
  const key = keys[0];
  if (key === undefined) {
    return value;
  }

  const rest = keys.slice(1);
  if (!Array.isArray(current) && !isObject(current)) {
    return setValue(isIndexKey(key) ? [] : {}, keys, value);
  }
  if (Array.isArray(current)) {
    const index = arrayIndex(key, current.length, true);
    if (index === undefined) {
      throw new Error('Invalid array index in JSON pointer');
    }
    const copy = current.slice();
    copy[index] = setValue(copy[index], rest, value);
    return copy;
  }

  const base = isObject(current) ? current : {};
  const copy: Record<string, unknown> = { ...base };
  copy[key] = setValue(copy[key], rest, value);
  return copy;
}

export function setAt<T>(obj: T, pointer: string, value: unknown): T {
  return setValue(obj, tokens(pointer), value) as T;
}

function removeValue(current: unknown, keys: string[]): unknown {
  const key = keys[0];
  if (key === undefined) {
    return undefined;
  }

  if (Array.isArray(current)) {
    const index = arrayIndex(key, current.length, false);
    if (index === undefined) {
      return current;
    }
    const copy = current.slice();
    if (keys.length === 1) {
      copy.splice(index, 1);
    } else {
      copy[index] = removeValue(copy[index], keys.slice(1));
    }
    return copy;
  }

  if (!isObject(current) || !Object.prototype.hasOwnProperty.call(current, key)) {
    return current;
  }

  const copy: Record<string, unknown> = { ...current };
  if (keys.length === 1) {
    delete copy[key];
  } else {
    copy[key] = removeValue(copy[key], keys.slice(1));
  }
  return copy;
}

export function removeAt<T>(obj: T, pointer: string): T {
  return removeValue(obj, tokens(pointer)) as T;
}

export function moveItem<T>(obj: T, arrayPointer: string, from: number, to: number): T {
  const current = getAt(obj, arrayPointer);
  if (!Array.isArray(current)) {
    throw new Error(`Not an array at ${arrayPointer}`);
  }
  if (!Number.isInteger(from) || from < 0 || from >= current.length) {
    throw new Error(`Invalid from index: ${from}`);
  }
  if (!Number.isInteger(to) || to < 0 || to >= current.length) {
    throw new Error(`Invalid to index: ${to}`);
  }

  const copy = current.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return setAt(obj, arrayPointer, copy);
}
