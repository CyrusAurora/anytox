import type { Doc } from '../schema.js';

export type PatchOp =
  | { op: 'add'; path: string; value: unknown }
  | { op: 'remove'; path: string }
  | { op: 'replace'; path: string; value: unknown }
  | { op: 'move'; from: string; path: string };

export class PatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PatchError';
  }
}

type Container = Record<string, unknown> | unknown[];

function isContainer(value: unknown): value is Container {
  return typeof value === 'object' && value !== null;
}

function unescapeToken(token: string, pointer: string): string {
  if (/~(?![01])/.test(token)) {
    throw new PatchError(`Invalid JSON pointer escape in: ${pointer}`);
  }
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

function parsePointer(pointer: string): string[] {
  if (pointer === '') return [];
  if (!pointer.startsWith('/')) {
    throw new PatchError(`Invalid JSON pointer: ${pointer}`);
  }
  return pointer
    .slice(1)
    .split('/')
    .map((token) => unescapeToken(token, pointer));
}

function arrayIndex(token: string, length: number, pointer: string, allowAppend: boolean): number {
  if (token === '-' && allowAppend) return length;
  if (!/^(0|[1-9]\d*)$/.test(token)) {
    throw new PatchError(`Invalid array index in path: ${pointer}`);
  }
  const index = Number(token);
  if (index > length || (!allowAppend && index >= length)) {
    throw new PatchError(`Array index out of bounds in path: ${pointer}`);
  }
  return index;
}

function hasOwn(target: Container, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function childAt(container: Container, token: string, pointer: string): unknown {
  if (Array.isArray(container)) {
    const index = arrayIndex(token, container.length, pointer, false);
    return container[index];
  }
  if (!hasOwn(container, token)) {
    throw new PatchError(`Path not found: ${pointer}`);
  }
  return container[token];
}

function resolveParent(
  root: unknown,
  tokens: string[],
  pointer: string,
): { parent: Container; key: string } {
  if (tokens.length === 0) {
    throw new PatchError(`Cannot operate on the document root: ${pointer}`);
  }

  let current: unknown = root;
  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (!isContainer(current)) {
      throw new PatchError(`Path not found: ${pointer}`);
    }
    current = childAt(current, tokens[index], pointer);
  }

  if (!isContainer(current)) {
    throw new PatchError(`Path not found: ${pointer}`);
  }

  return { parent: current, key: tokens[tokens.length - 1] };
}

function addAt(parent: Container, key: string, value: unknown, pointer: string): void {
  if (Array.isArray(parent)) {
    const index = arrayIndex(key, parent.length, pointer, true);
    if (index === parent.length) parent.push(value);
    else parent.splice(index, 0, value);
    return;
  }
  parent[key] = value;
}

function removeAt(parent: Container, key: string, pointer: string): unknown {
  if (Array.isArray(parent)) {
    const index = arrayIndex(key, parent.length, pointer, false);
    return parent.splice(index, 1)[0];
  }
  if (!hasOwn(parent, key)) {
    throw new PatchError(`Path not found: ${pointer}`);
  }
  const value = parent[key];
  delete parent[key];
  return value;
}

function replaceAt(parent: Container, key: string, value: unknown, pointer: string): void {
  if (Array.isArray(parent)) {
    const index = arrayIndex(key, parent.length, pointer, false);
    parent[index] = value;
    return;
  }
  if (!hasOwn(parent, key)) {
    throw new PatchError(`Path not found: ${pointer}`);
  }
  parent[key] = value;
}

function isStrictPrefix(prefix: string[], tokens: string[]): boolean {
  if (prefix.length >= tokens.length) return false;
  return prefix.every((token, index) => token === tokens[index]);
}

export function applyPatch(doc: Doc, ops: readonly PatchOp[]): Doc {
  let root: unknown = structuredClone(doc);

  for (const op of ops) {
    switch (op.op) {
      case 'add': {
        const tokens = parsePointer(op.path);
        if (tokens.length === 0) {
          root = op.value;
          break;
        }
        const { parent, key } = resolveParent(root, tokens, op.path);
        addAt(parent, key, op.value, op.path);
        break;
      }

      case 'remove': {
        const tokens = parsePointer(op.path);
        if (tokens.length === 0) {
          throw new PatchError('Cannot remove the document root');
        }
        const { parent, key } = resolveParent(root, tokens, op.path);
        removeAt(parent, key, op.path);
        break;
      }

      case 'replace': {
        const tokens = parsePointer(op.path);
        if (tokens.length === 0) {
          root = op.value;
          break;
        }
        const { parent, key } = resolveParent(root, tokens, op.path);
        replaceAt(parent, key, op.value, op.path);
        break;
      }

      case 'move': {
        const fromTokens = parsePointer(op.from);
        const pathTokens = parsePointer(op.path);
        if (fromTokens.length === 0) {
          throw new PatchError('Cannot move the document root');
        }
        if (isStrictPrefix(fromTokens, pathTokens)) {
          throw new PatchError(`Cannot move a value into its own child: ${op.path}`);
        }

        const from = resolveParent(root, fromTokens, op.from);
        const value = removeAt(from.parent, from.key, op.from);

        if (pathTokens.length === 0) {
          root = value;
          break;
        }

        const to = resolveParent(root, pathTokens, op.path);
        addAt(to.parent, to.key, value, op.path);
        break;
      }

      default: {
        const unknownOp = op as { op?: unknown };
        throw new PatchError(`Unsupported patch operation: ${String(unknownOp.op)}`);
      }
    }
  }

  return root as Doc;
}
