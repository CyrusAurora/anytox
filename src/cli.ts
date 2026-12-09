import { spawn } from 'node:child_process';
import { existsSync, realpathSync, rmSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { exportPdf, exportPng, findBrowser } from './browser.js';
import { embedLocalImages, embedRemoteImages, readInput, resolveOutputPath } from './cli-lib.js';
import type { ReadInput } from './cli-lib.js';
import { docToMarkdown } from './export/markdown.js';
import { extractDoc } from './extract.js';
import { detectKind, importAny, importPdf } from './import/index.js';
import type { ImportKind } from './import/index.js';
import { importHtml } from './import/html.js';
import { runMcpServer } from './mcp.js';
import { PROVIDERS } from './llm/client.js';
import type { ProviderName, ProviderPreset } from './llm/client.js';
import { renderHtml } from './render/index.js';
import { normalize, THEMES, validate } from './schema.js';
import type { Doc, Issue, ThemeId } from './schema.js';
import { VERSION } from './version.js';

const OPTIONS = {
  output: { type: 'string', short: 'o' },
  theme: { type: 'string' },
  deck: { type: 'boolean' },
  title: { type: 'string' },
  lang: { type: 'string' },
  json: { type: 'boolean' },
  ai: { type: 'boolean' },
  provider: { type: 'string' },
  model: { type: 'string' },
  'base-url': { type: 'string' },
  open: { type: 'boolean' },
  'no-embed': { type: 'boolean' },
  width: { type: 'string' },
  height: { type: 'string' },
  slide: { type: 'string' },
  paper: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

interface CliValues {
  output?: string;
  theme?: string;
  deck?: boolean;
  title?: string;
  lang?: string;
  json?: boolean;
  ai?: boolean;
  provider?: string;
  model?: string;
  'base-url'?: string;
  open?: boolean;
  'no-embed'?: boolean;
  width?: string;
  height?: string;
  slide?: string;
  paper?: string;
  help?: boolean;
  version?: boolean;
}

interface AiConfig {
  apiKey: string;
  provider: ProviderName;
  baseURL: string;
  model: string;
}

type StructureFn = (doc: Doc, sourceText: string, options: AiConfig) => Promise<unknown>;

const PROVIDER_NAMES: readonly ProviderName[] = ['openrouter', 'openai-compatible', 'agnes'];
const useColor = process.stdout.isTTY === true && process.env.NO_COLOR === undefined;
const BROWSER_EXPORT_TIMEOUT_MS = 60_000;
const BROWSER_MISSING =
  'PDF and PNG export need Chrome, Edge or Chromium. Set ANYTOX_BROWSER to its path.';

class CliError extends Error {
  readonly code: number;

  constructor(message: string, code = 1) {
    super(message);
    this.name = 'CliError';
    this.code = code;
  }
}

function style(code: string, text: string): string {
  return useColor ? `\u001b[${code}m${text}\u001b[0m` : text;
}

function usage(): string {
  return [
    style('1', 'Usage:'),
    '  anytox <input> [options]',
    '  anytox md <file.html> [-o out.md]',
    '  anytox extract <file.html> [-o out.json]',
    '  anytox pdf <file.html> [-o out.pdf] [--deck]',
    '  anytox png <file.html> [-o out.png] [--width 1280] [--height 720] [--slide N]',
    '  anytox mcp',
    '',
    'Input may be a file path, - for stdin, or an http(s) URL.',
    '',
    'Commands:',
    '  md <file.html>        Convert an AnyToX file to Markdown',
    '  extract <file.html>   Extract the Doc JSON from an AnyToX file',
    '  pdf <file.html>       Export a PDF with a local Chrome, Edge, or Chromium',
    '  png <file.html>       Export a PNG screenshot with a local browser',
    '  mcp                   Start the MCP server over stdio',
    '',
    style('1', 'Options:'),
    '  -o, --output <path>   Write output to <path>',
    '      --theme <name>    paper, ink, studio, sage, mono, or dusk',
    '      --deck            Render as a deck',
    '      --title <text>    Override the document title',
    '      --lang <code>     Set the document language',
    '      --json            Print Doc JSON to stdout',
    '      --ai              Structure the input with a model',
    '      --provider <name> openrouter, openai-compatible, or agnes (required with --ai)',
    '      --model <id>      Model id',
    '      --base-url <url>  OpenAI-compatible base URL',
    '      --no-embed        Keep remote images as links',
    '      --open            Open the output file',
    '      --paper <size>    PDF paper: a4 (default) or letter',
    '      --width <px>      PNG viewport width (default 1280)',
    '      --height <px>     PNG viewport height (default 720)',
    '      --slide <n>       PNG of a single deck slide',
    '  -h, --help            Show this help',
    '  -v, --version         Show the version',
  ].join('\n');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isDocLike(value: unknown): value is Doc {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFileInput(input: string): boolean {
  return input !== '-' && !/^https?:\/\//i.test(input);
}

function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function warn(message: string): void {
  process.stderr.write(`${style('33', 'anytox: warning:')} ${message}\n`);
}

function reportIssues(issues: Issue[]): void {
  for (const issue of issues) {
    process.stderr.write(`anytox: ${issue.path === '' ? '/' : issue.path}: ${issue.message}\n`);
  }
}

async function writeOutput(file: string, content: string): Promise<number> {
  await writeFile(file, content, 'utf8');
  const size = Buffer.byteLength(content);
  process.stdout.write(`Wrote ${file} (${formatSize(size)})\n`);
  return size;
}

function openPath(file: string): void {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open';
  const args = [file];

  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    return;
  }
}

function inputKind(input: ReadInput): ImportKind {
  const mime = input.mime?.split(';')[0]?.trim().toLowerCase();
  if (mime === 'text/html' || mime === 'application/xhtml+xml') {
    return 'html';
  }
  return detectKind({ name: input.name, text: input.text, bytes: input.bytes, mime: input.mime });
}

async function importInput(input: ReadInput): Promise<Doc> {
  const kind = inputKind(input);
  if (kind === 'pdf') {
    return importPdf(input.bytes, { name: input.name });
  }
  if (kind === 'html') {
    return importHtml(input.text, { name: input.name, url: input.url });
  }
  return importAny({ name: input.name, text: input.text, mime: input.mime, url: input.url });
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) {
    return fallback;
  }
  if (!/^\d+$/.test(value)) {
    throw new CliError(`Invalid ${name}: ${value}`, 2);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new CliError(`Invalid ${name}: ${value}`, 2);
  }
  return parsed;
}

function requireLocalFile(positionals: string[]): string {
  const source = requireInput(positionals);
  if (!isFileInput(source)) {
    throw new CliError('PDF and PNG export need a local HTML file', 2);
  }
  const file = path.resolve(source);
  if (!existsSync(file)) {
    throw new CliError(`File not found: ${source}`, 2);
  }
  return file;
}

function requireBrowser(): string {
  const browser = findBrowser();
  if (browser === null) {
    throw new CliError(BROWSER_MISSING, 2);
  }
  return browser;
}

function reportBrowserOutput(output: string): void {
  const size = statSync(output).size;
  process.stdout.write(`Wrote ${output} (${formatSize(size)})\n`);
}

async function runBrowserExport(
  output: string,
  run: () => Promise<void>,
): Promise<void> {
  rmSync(output, { force: true });
  try {
    await run();
  } catch (error) {
    rmSync(output, { force: true });
    throw new CliError(`Browser failed: ${messageOf(error)}`, 1);
  }
  if (!existsSync(output)) {
    throw new CliError('Browser did not write the output file', 1);
  }
  reportBrowserOutput(output);
}

export type PaperSize = 'a4' | 'letter';

export function parsePaper(value: string | undefined): PaperSize {
  if (value === undefined) {
    return 'a4';
  }
  if (value === 'a4' || value === 'letter') {
    return value;
  }
  throw new CliError(`Invalid paper: ${value}`, 2);
}

export interface ExportUrlOptions {
  deck?: boolean;
  slide?: number;
  paper?: PaperSize;
}

export function buildExportUrl(file: string, options: ExportUrlOptions = {}): string {
  const url = pathToFileURL(file);
  url.searchParams.set('export', '1');
  if (options.paper !== undefined) {
    url.searchParams.set('paper', options.paper);
  }
  if (options.deck === true) {
    url.searchParams.set('view', 'deck');
    url.searchParams.set('print', 'deck');
  }
  if (options.slide !== undefined) {
    url.searchParams.set('view', 'deck');
    url.hash = String(options.slide);
  }
  return url.href;
}

async function runPdf(positionals: string[], values: CliValues): Promise<number> {
  const file = requireLocalFile(positionals);
  const browser = requireBrowser();
  const output = resolveOutputPath(file, '', values.output, process.cwd(), '.pdf');
  const paper = parsePaper(values.paper);
  const url = buildExportUrl(file, { deck: values.deck === true, paper });

  await runBrowserExport(output, () =>
    exportPdf(browser, url, output, {
      width: 1280,
      height: 720,
      timeoutMs: BROWSER_EXPORT_TIMEOUT_MS,
    }),
  );
  return 0;
}

async function runPng(positionals: string[], values: CliValues): Promise<number> {
  const width = positiveInteger(values.width, 1280, 'width');
  const height = positiveInteger(values.height, 720, 'height');
  const slide = values.slide === undefined ? undefined : positiveInteger(values.slide, 1, 'slide');
  const file = requireLocalFile(positionals);
  const browser = requireBrowser();
  const output = resolveOutputPath(file, '', values.output, process.cwd(), '.png');
  const url = buildExportUrl(file, { slide });

  await runBrowserExport(output, () =>
    exportPng(browser, url, output, {
      width,
      height,
      timeoutMs: BROWSER_EXPORT_TIMEOUT_MS,
    }),
  );
  return 0;
}

const PROVIDER_REQUIRED =
  '--ai needs a provider. Pass --provider openrouter or --provider openai-compatible (with --base-url), ' +
  'plus --model <model-id>. Set your key in ANYTOX_API_KEY.';

function providerName(values: CliValues): ProviderName {
  const value = values.provider;
  if (value === undefined) {
    if (values['base-url'] !== undefined) {
      return 'openai-compatible';
    }
    throw new CliError(PROVIDER_REQUIRED, 2);
  }
  if ((PROVIDER_NAMES as readonly string[]).includes(value)) {
    return value as ProviderName;
  }
  throw new CliError('Unknown provider: ' + value + '. Use openrouter, openai-compatible or agnes.', 2);
}

function aiConfig(values: CliValues): AiConfig {
  const provider = providerName(values);
  const preset: ProviderPreset = PROVIDERS[provider];
  const apiKey = process.env.ANYTOX_API_KEY || process.env[preset.env] || '';
  const envNames = preset.env === 'ANYTOX_API_KEY' ? 'ANYTOX_API_KEY' : `ANYTOX_API_KEY or ${preset.env}`;

  if (apiKey === '') {
    throw new CliError(`Missing API key. Set ${envNames}.`, 2);
  }

  const baseURL = values['base-url'] ?? preset.baseURL;
  if (baseURL === undefined || baseURL === '') {
    throw new CliError(`Missing base URL. Set --base-url for provider ${provider}.`, 2);
  }

  const model = values.model ?? preset.model ?? '';
  if (model === '') {
    throw new CliError(`Missing model. Set --model for provider ${provider}.`, 2);
  }

  return { apiKey, provider, baseURL, model };
}

async function loadStructure(): Promise<StructureFn> {
  let module: typeof import('./llm/structure.js');
  try {
    module = await import('./llm/structure.js');
  } catch {
    throw new CliError('AI mode is not available in this build', 2);
  }

  if (typeof module.aiStructure !== 'function') {
    throw new CliError('AI mode is not available in this build', 2);
  }
  return module.aiStructure as StructureFn;
}

interface StructuredResult {
  doc: Doc;
  fallback: boolean;
}

async function structureWithAi(doc: Doc, text: string, config: AiConfig): Promise<StructuredResult> {
  const structure = await loadStructure();
  let result: unknown;
  try {
    result = await structure(doc, text, config);
  } catch (error) {
    throw new CliError(`AI request failed: ${messageOf(error)}`, 1);
  }

  if (typeof result === 'string') {
    try {
      result = JSON.parse(result) as unknown;
    } catch {
      throw new CliError('AI mode returned invalid JSON', 1);
    }
  }

  const wrapped = isDocLike(result)
    ? (result as Doc & { doc?: unknown; fallback?: unknown })
    : undefined;
  const candidate = wrapped !== undefined && isDocLike(wrapped.doc) ? wrapped.doc : result;
  if (!isDocLike(candidate)) {
    throw new CliError('AI mode returned an invalid document', 1);
  }
  return { doc: candidate, fallback: wrapped?.fallback === true };
}

function applyOverrides(doc: Doc, values: CliValues): void {
  if (values.theme !== undefined) {
    if (!(THEMES as readonly string[]).includes(values.theme)) {
      throw new CliError(`Unknown theme: ${values.theme}`, 1);
    }
    doc.theme = values.theme as ThemeId;
  }
  if (values.deck === true) {
    doc.view = 'deck';
  }
  if (values.title !== undefined) {
    doc.title = values.title;
  }
  if (values.lang !== undefined) {
    doc.lang = values.lang;
  }
}

function requireInput(positionals: string[]): string {
  if (positionals.length === 0) {
    throw new CliError(`Missing input\n\n${usage()}`, 2);
  }
  if (positionals.length > 1) {
    throw new CliError(`Expected a single input, got ${positionals.length}`, 2);
  }
  return positionals[0];
}

async function runConvert(positionals: string[], values: CliValues): Promise<number> {
  const source = requireInput(positionals);
  const wantAi = values.ai === true;
  const input = await readInput(source, { userAgent: `anytox/${VERSION}` });
  const kind = inputKind(input);
  const imported = await importInput(input);

  let doc = imported;
  if (wantAi && kind === 'csv') {
    process.stderr.write('AI mode is not needed for tables; using the data as is.\n');
  } else if (wantAi) {
    const ai = aiConfig(values);
    const started = Date.now();
    const structured = await structureWithAi(imported, input.text, ai);
    doc = structured.doc;
    if (structured.fallback) {
      warn('AI outline was invalid; using the imported document as is.');
    }
    const elapsed = (Date.now() - started) / 1000;
    process.stderr.write(`anytox: model ${ai.model} (${elapsed.toFixed(1)}s)\n`);
  }
  doc = normalize(doc);
  applyOverrides(doc, values);

  if (isFileInput(source)) {
    doc = await embedLocalImages(doc, path.resolve(source), { warn });
  }
  if (values['no-embed'] !== true) {
    doc = await embedRemoteImages(doc, { warn });
  }

  const issues = validate(doc);
  if (issues.length > 0) {
    reportIssues(issues);
    return 1;
  }

  if (values.json === true) {
    process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
    return 0;
  }

  const output = resolveOutputPath(source, doc.title, values.output);
  const html = renderHtml(doc, { generator: `AnyToX ${VERSION}` });
  await writeOutput(output, html);

  if (values.open === true) {
    openPath(output);
  }
  return 0;
}

async function runMarkdown(positionals: string[], values: CliValues): Promise<number> {
  const source = requireInput(positionals);
  const input = await readInput(source, { userAgent: `anytox/${VERSION}` });
  const doc = await importInput(input);
  const markdown = docToMarkdown(doc);

  if (values.output === undefined) {
    process.stdout.write(markdown);
    return 0;
  }

  const output = resolveOutputPath(source, doc.title, values.output, process.cwd(), '.md');
  await writeOutput(output, markdown);
  if (values.open === true) {
    openPath(output);
  }
  return 0;
}

async function runExtract(positionals: string[], values: CliValues): Promise<number> {
  const source = requireInput(positionals);
  const input = await readInput(source, { userAgent: `anytox/${VERSION}` });
  const doc = extractDoc(input.text);
  const json = `${JSON.stringify(doc, null, 2)}\n`;

  if (values.output === undefined) {
    process.stdout.write(json);
    return 0;
  }

  const output = resolveOutputPath(source, doc.title, values.output, process.cwd(), '.json');
  await writeOutput(output, json);
  if (values.open === true) {
    openPath(output);
  }
  return 0;
}

export async function main(args: string[]): Promise<number> {
  let parsed: { values: CliValues; positionals: string[] };
  try {
    parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    process.stderr.write(`anytox: ${messageOf(error)}\n\n${usage()}\n`);
    return 2;
  }

  const { values, positionals } = parsed;
  if (values.help === true) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  if (values.version === true) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  try {
    const command = positionals[0];
    if (command === 'mcp') {
      return await runMcpServer();
    }
    if (command === 'md') {
      return await runMarkdown(positionals.slice(1), values);
    }
    if (command === 'extract') {
      return await runExtract(positionals.slice(1), values);
    }
    if (command === 'pdf') {
      return await runPdf(positionals.slice(1), values);
    }
    if (command === 'png') {
      return await runPng(positionals.slice(1), values);
    }
    return await runConvert(positionals, values);
  } catch (error) {
    process.stderr.write(`anytox: ${messageOf(error)}\n`);
    return error instanceof CliError ? error.code : 1;
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) {
    return false;
  }
  try {
    return realpathSync(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
