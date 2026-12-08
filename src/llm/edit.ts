import { chat } from './client.js';
import type { ChatMessage, ChatUsage } from './client.js';
import { EDIT_SYSTEM_PROMPT, buildEditUserPrompt } from './prompts.js';
import { applyPatch, PatchError } from './patch.js';
import type { PatchOp } from './patch.js';
import { validate } from '../schema.js';
import type { Doc, Issue } from '../schema.js';

export interface EditConfig {
  baseURL: string;
  apiKey: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface EditResult {
  doc: Doc;
  ops: PatchOp[];
  attempts: number;
  usage?: ChatUsage;
}

export class EditError extends Error {
  readonly issues: Issue[];

  constructor(issues: Issue[]) {
    super(`AI edit failed: ${issues.map((issue) => `${issue.path || '/'}: ${issue.message}`).join('; ')}`);
    this.name = 'EditError';
    this.issues = issues;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function parseOps(value: unknown): PatchOp[] {
  if (!Array.isArray(value)) {
    throw new PatchError('Patch must be a JSON array');
  }

  return value.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.op !== 'string') {
      throw new PatchError(`Operation ${index} must be an object with an op`);
    }

    switch (entry.op) {
      case 'add':
      case 'replace': {
        if (typeof entry.path !== 'string' || !hasOwn(entry, 'value')) {
          throw new PatchError(`Operation ${index} needs path and value`);
        }
        return { op: entry.op, path: entry.path, value: entry.value };
      }
      case 'remove': {
        if (typeof entry.path !== 'string') {
          throw new PatchError(`Operation ${index} needs path`);
        }
        return { op: 'remove', path: entry.path };
      }
      case 'move': {
        if (typeof entry.from !== 'string' || typeof entry.path !== 'string') {
          throw new PatchError(`Operation ${index} needs from and path`);
        }
        return { op: 'move', from: entry.from, path: entry.path };
      }
      default:
        throw new PatchError(`Unsupported patch operation: ${entry.op}`);
    }
  });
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

function repairPrompt(issues: Issue[]): string {
  const lines = issues.map((issue) => `- ${issue.path || '/'}: ${issue.message}`);
  return `The previous patch was rejected. Return a corrected RFC 6902 JSON Patch array only.\n\nIssues:\n${lines.join('\n')}`;
}

function issueFromError(error: unknown): Issue {
  const message = error instanceof Error ? error.message : String(error);
  return { path: '', message };
}

function applyAndValidate(doc: Doc, value: unknown): { doc?: Doc; ops?: PatchOp[]; issues: Issue[] } {
  let ops: PatchOp[];
  try {
    ops = parseOps(value);
  } catch (error) {
    return { issues: [issueFromError(error)] };
  }

  let next: Doc;
  try {
    next = applyPatch(doc, ops);
  } catch (error) {
    return { ops, issues: [issueFromError(error)] };
  }

  const issues = validate(next);
  if (issues.length > 0) return { ops, issues };
  return { doc: next, ops, issues };
}

export async function aiEdit(doc: Doc, instruction: string, cfg: EditConfig): Promise<EditResult> {
  const messages: ChatMessage[] = [
    { role: 'system', content: EDIT_SYSTEM_PROMPT },
    { role: 'user', content: buildEditUserPrompt(doc, instruction) },
  ];

  let attempts = 0;
  let usage: ChatUsage = {};

  const ask = async (): Promise<{ text: string; result: ReturnType<typeof applyAndValidate> }> => {
    attempts += 1;
    const reply = await chat({
      baseURL: cfg.baseURL,
      apiKey: cfg.apiKey,
      model: cfg.model,
      messages,
      temperature: cfg.temperature ?? 0,
      maxTokens: cfg.maxTokens,
      signal: cfg.signal,
    });
    usage = addUsage(usage, reply.usage);

    let parsed: unknown;
    try {
      parsed = JSON.parse(reply.text) as unknown;
    } catch {
      return {
        text: reply.text,
        result: { issues: [{ path: '', message: 'Patch was not valid JSON' }] },
      };
    }

    return { text: reply.text, result: applyAndValidate(doc, parsed) };
  };

  const first = await ask();
  if (first.result.doc !== undefined && first.result.ops !== undefined) {
    return {
      doc: first.result.doc,
      ops: first.result.ops,
      attempts,
      usage: hasUsage(usage) ? usage : undefined,
    };
  }

  messages.push({ role: 'assistant', content: first.text });
  messages.push({ role: 'user', content: repairPrompt(first.result.issues) });

  const second = await ask();
  if (second.result.doc !== undefined && second.result.ops !== undefined) {
    return {
      doc: second.result.doc,
      ops: second.result.ops,
      attempts,
      usage: hasUsage(usage) ? usage : undefined,
    };
  }

  throw new EditError(second.result.issues);
}
