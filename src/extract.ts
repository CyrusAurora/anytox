import { validate } from './schema.js';
import type { Doc } from './schema.js';

const DOC_SCRIPT = /<script\b[^>]*(?:^|\s)id\s*=\s*(["'])anytox-doc\1[^>]*>([\s\S]*?)<\/script>/i;

export function extractDoc(html: string): Doc {
  const match = DOC_SCRIPT.exec(html);
  if (!match) {
    throw new Error('AnyToX document script (#anytox-doc) not found');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(match[2]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid AnyToX document JSON: ${detail}`);
  }

  const issues = validate(parsed);
  if (issues.length > 0) {
    const detail = issues.map((issue) => `${issue.path || '/'}: ${issue.message}`).join('; ');
    throw new Error(`Invalid AnyToX document: ${detail}`);
  }

  return parsed as Doc;
}
