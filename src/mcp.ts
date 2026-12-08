import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { readInput, embedLocalImages, embedRemoteImages, resolveOutputPath } from './cli-lib.js';
import { docToMarkdown } from './export/markdown.js';
import { extractDoc } from './extract.js';
import { importAny, importCsv, importHtml, importMarkdown, importText } from './import/index.js';
import { renderHtml } from './render/index.js';
import { normalize, THEMES, validate } from './schema.js';
import type { Doc, Issue, ThemeId } from './schema.js';
import { VERSION } from './version.js';

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
const DEFAULT_PROTOCOL_VERSION = '2025-06-18';
const FORMATS = ['markdown', 'csv', 'text', 'html'] as const;

type TextFormat = (typeof FORMATS)[number];
type View = 'page' | 'deck';

interface TextContent {
  type: 'text';
  text: string;
}

interface ToolResult {
  content: TextContent[];
  isError?: boolean;
}

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

interface LoadedDoc {
  doc: Doc;
  abs: string;
  json: boolean;
}

const CONVERT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    input: {
      type: 'string',
      description: 'File path or http(s) URL to import. Relative paths resolve against the current directory.',
    },
    text: {
      type: 'string',
      description: 'Raw content to convert instead of reading input.',
    },
    format: {
      type: 'string',
      enum: [...FORMATS],
      description: 'Format of raw text (default markdown).',
    },
    output: {
      type: 'string',
      description: 'Output HTML path. Defaults next to the input file or in the current directory.',
    },
    theme: {
      type: 'string',
      enum: [...THEMES],
      description: 'Visual theme.',
    },
    view: {
      type: 'string',
      enum: ['page', 'deck'],
      description: 'Render as a reading page or a slide deck.',
    },
    title: {
      type: 'string',
      description: 'Override the document title.',
    },
  },
  anyOf: [{ required: ['input'] }, { required: ['text'] }],
};

export const TOOLS: ToolDefinition[] = [
  {
    name: 'convert',
    description:
      'Convert a document, data file, or raw text into a single self-contained HTML page or slide deck. Returns the output path, title, section count, and file size.',
    inputSchema: CONVERT_SCHEMA,
  },
  {
    name: 'to_markdown',
    description: 'Return the Markdown representation of an AnyToX HTML file or saved Doc JSON file.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'AnyToX .html or Doc .json file.' },
      },
      required: ['file'],
    },
  },
  {
    name: 'get_doc',
    description: 'Return the Doc JSON stored in an AnyToX HTML file or saved Doc JSON file.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'AnyToX .html or Doc .json file.' },
      },
      required: ['file'],
    },
  },
  {
    name: 'update_doc',
    description:
      'Validate a new Doc and rewrite an AnyToX file. Keeps the existing theme and view unless the new Doc sets them. Returns validation issues when invalid.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'AnyToX .html or Doc .json file to rewrite.' },
        doc: { type: 'object', description: 'Complete replacement Doc.' },
      },
      required: ['file', 'doc'],
    },
  },
];

class RpcError extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issueText(issues: Issue[]): string {
  return issues.map((issue) => `${issue.path === '' ? '/' : issue.path}: ${issue.message}`).join('\n');
}

function textResult(text: string): ToolResult {
  return { content: [{ type: 'text', text }] };
}

function errorResult(text: string): ToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function warn(message: string): void {
  process.stderr.write(`anytox: warning: ${message}\n`);
}

function stringArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new Error(`${key} must be a string`);
  }
  return value;
}

function requiredString(args: Record<string, unknown>, key: string): string {
  const value = stringArg(args, key);
  if (value === undefined || value === '') {
    throw new Error(`${key} is required`);
  }
  return value;
}

function formatArg(args: Record<string, unknown>): TextFormat | undefined {
  const value = stringArg(args, 'format');
  if (value === undefined) {
    return undefined;
  }
  if (!(FORMATS as readonly string[]).includes(value)) {
    throw new Error(`format must be one of ${FORMATS.join(', ')}`);
  }
  return value as TextFormat;
}

function themeArg(args: Record<string, unknown>): ThemeId | undefined {
  const value = stringArg(args, 'theme');
  if (value === undefined) {
    return undefined;
  }
  if (!(THEMES as readonly string[]).includes(value)) {
    throw new Error(`theme must be one of ${THEMES.join(', ')}`);
  }
  return value as ThemeId;
}

function viewArg(args: Record<string, unknown>): View | undefined {
  const value = stringArg(args, 'view');
  if (value === undefined) {
    return undefined;
  }
  if (value !== 'page' && value !== 'deck') {
    throw new Error('view must be page or deck');
  }
  return value;
}

function isUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function importRaw(format: TextFormat, text: string, name?: string, url?: string): Doc {
  switch (format) {
    case 'markdown':
      return importMarkdown(text, { name });
    case 'csv':
      return importCsv(text, { name });
    case 'text':
      return importText(text, { name });
    case 'html':
      return importHtml(text, { name, url });
  }
}

async function convert(args: Record<string, unknown>): Promise<ToolResult> {
  const input = stringArg(args, 'input');
  const rawText = stringArg(args, 'text');
  const output = stringArg(args, 'output');
  const title = stringArg(args, 'title');
  const theme = themeArg(args);
  const view = viewArg(args);
  const format = formatArg(args);

  if (rawText === undefined && input === undefined) {
    throw new Error('Provide input or text');
  }
  if (input === '-') {
    throw new Error('stdin is not available over MCP');
  }

  let doc: Doc;
  let source: string;
  let inputPath: string | undefined;

  if (rawText !== undefined) {
    const name = input !== undefined && !isUrl(input) ? path.basename(input) : undefined;
    const url = input !== undefined && isUrl(input) ? input : undefined;
    doc = importRaw(format ?? 'markdown', rawText, name, url);
    source = input !== undefined && !isUrl(input) ? input : '-';
    inputPath = input !== undefined && !isUrl(input) ? path.resolve(input) : undefined;
  } else {
    const value = input as string;
    const read = await readInput(value, { userAgent: `anytox/${VERSION}` });
    doc = await importAny({
      name: read.name,
      text: read.text,
      bytes: read.bytes,
      mime: read.mime,
      url: read.url,
    });
    source = value;
    inputPath = isUrl(value) ? undefined : path.resolve(value);
  }

  doc = normalize(doc);
  if (theme !== undefined) {
    doc.theme = theme;
  }
  if (view !== undefined) {
    doc.view = view;
  }
  if (title !== undefined) {
    doc.title = title;
  }

  if (inputPath !== undefined) {
    doc = await embedLocalImages(doc, inputPath, { warn });
  }
  doc = await embedRemoteImages(doc, { warn });

  const issues = validate(doc);
  if (issues.length > 0) {
    throw new Error(`Invalid document:\n${issueText(issues)}`);
  }

  const target = resolveOutputPath(source, doc.title, output);
  const html = renderHtml(doc, { generator: `AnyToX ${VERSION}` });
  await writeFile(target, html, 'utf8');

  return textResult(
    [
      `Wrote ${target}`,
      `Title: ${doc.title}`,
      `Sections: ${doc.sections.length}`,
      `Size: ${formatSize(Buffer.byteLength(html))}`,
    ].join('\n'),
  );
}

async function loadDocFile(file: string): Promise<LoadedDoc> {
  const abs = path.resolve(file);
  const text = await readFile(abs, 'utf8');
  const json = path.extname(abs).toLowerCase() === '.json';

  if (!json) {
    return { doc: extractDoc(text), abs, json };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON: ${messageOf(error)}`);
  }
  const issues = validate(parsed);
  if (issues.length > 0) {
    throw new Error(`Invalid AnyToX document:\n${issueText(issues)}`);
  }
  return { doc: parsed as Doc, abs, json };
}

async function toMarkdown(args: Record<string, unknown>): Promise<ToolResult> {
  const loaded = await loadDocFile(requiredString(args, 'file'));
  return textResult(docToMarkdown(loaded.doc));
}

async function getDoc(args: Record<string, unknown>): Promise<ToolResult> {
  const loaded = await loadDocFile(requiredString(args, 'file'));
  return textResult(JSON.stringify(loaded.doc, null, 2));
}

async function updateDoc(args: Record<string, unknown>): Promise<ToolResult> {
  const file = requiredString(args, 'file');
  const incoming = args.doc;
  if (!isRecord(incoming)) {
    throw new Error('doc must be an object');
  }

  const existing = await loadDocFile(file);
  const candidate = structuredClone(incoming);
  if (candidate.theme === undefined) {
    candidate.theme = existing.doc.theme;
  }
  if (candidate.view === undefined) {
    candidate.view = existing.doc.view;
  }

  const issues = validate(candidate);
  if (issues.length > 0) {
    return errorResult(issueText(issues));
  }

  const doc = normalize(candidate as unknown as Doc);
  const finalIssues = validate(doc);
  if (finalIssues.length > 0) {
    return errorResult(issueText(finalIssues));
  }

  const content = existing.json
    ? `${JSON.stringify(doc, null, 2)}\n`
    : renderHtml(doc, { generator: `AnyToX ${VERSION}` });
  await writeFile(existing.abs, content, 'utf8');

  return textResult(
    [
      `Updated ${existing.abs}`,
      `Title: ${doc.title}`,
      `Sections: ${doc.sections.length}`,
      `Theme: ${doc.theme}`,
      `View: ${doc.view}`,
    ].join('\n'),
  );
}

async function callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case 'convert':
      return convert(args);
    case 'to_markdown':
      return toMarkdown(args);
    case 'get_doc':
      return getDoc(args);
    case 'update_doc':
      return updateDoc(args);
    default:
      return errorResult(`Unknown tool: ${name}`);
  }
}

function initializeResult(params: unknown): unknown {
  const requested = isRecord(params) ? params.protocolVersion : undefined;
  const protocolVersion =
    typeof requested === 'string' && (PROTOCOL_VERSIONS as readonly string[]).includes(requested)
      ? requested
      : DEFAULT_PROTOCOL_VERSION;

  return {
    protocolVersion,
    capabilities: { tools: {} },
    serverInfo: { name: 'anytox', version: VERSION },
  };
}

async function callToolRequest(params: unknown): Promise<ToolResult> {
  if (!isRecord(params) || typeof params.name !== 'string') {
    throw new RpcError(-32602, 'Invalid params');
  }
  const args = params.arguments === undefined ? {} : params.arguments;
  if (!isRecord(args)) {
    throw new RpcError(-32602, 'Invalid params');
  }

  try {
    return await callTool(params.name, args);
  } catch (error) {
    return errorResult(messageOf(error));
  }
}

async function dispatch(method: string, params: unknown): Promise<unknown> {
  switch (method) {
    case 'initialize':
      return initializeResult(params);
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call':
      return callToolRequest(params);
    default:
      throw new RpcError(-32601, 'Method not found');
  }
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function requestId(message: Record<string, unknown>): string | number | null {
  const id = message.id;
  return typeof id === 'string' || typeof id === 'number' || id === null ? id : null;
}

function errorResponse(id: string | number | null, code: number, message: string): unknown {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

async function handleMessage(line: string, send: (message: unknown) => void): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    send(errorResponse(null, -32700, 'Parse error'));
    return;
  }

  if (!isRecord(parsed)) {
    send(errorResponse(null, -32600, 'Invalid Request'));
    return;
  }

  const method = parsed.method;
  const hasId = hasOwn(parsed, 'id');
  if (typeof method !== 'string') {
    if (hasId) {
      send(errorResponse(requestId(parsed), -32600, 'Invalid Request'));
    }
    return;
  }
  if (method === 'notifications/initialized' || !hasId) {
    return;
  }

  const id = requestId(parsed);
  try {
    const result = await dispatch(method, parsed.params);
    send({ jsonrpc: '2.0', id, result });
  } catch (error) {
    if (error instanceof RpcError) {
      send(errorResponse(id, error.code, error.message));
    } else {
      send(errorResponse(id, -32603, messageOf(error)));
    }
  }
}

export async function runMcpServer(
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Promise<number> {
  const reader = createInterface({ input, crlfDelay: Infinity });
  const send = (message: unknown): void => {
    output.write(`${JSON.stringify(message)}\n`);
  };

  for await (const line of reader) {
    if (line.trim() === '') {
      continue;
    }
    await handleMessage(line, send);
  }

  return 0;
}
