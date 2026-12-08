import { realpathSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Block, Doc } from './schema.js';

export const INPUT_TIMEOUT_MS = 20_000;
export const REMOTE_IMAGE_TIMEOUT_MS = 15_000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

export interface ReadInputOptions {
  stdin?: AsyncIterable<string | Uint8Array>;
  fetch?: typeof fetch;
  userAgent?: string;
  timeoutMs?: number;
}

export interface ReadInput {
  source: string;
  name?: string;
  bytes: Uint8Array;
  text: string;
  url?: string;
  mime?: string;
}

export interface EmbedImagesOptions {
  fetch?: typeof fetch;
  warn?: (message: string) => void;
  maxBytes?: number;
  timeoutMs?: number;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

function toBytes(chunks: Array<string | Uint8Array>): Uint8Array {
  return Buffer.concat(chunks.map((chunk) => (typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk))));
}

function urlName(value: string): string | undefined {
  try {
    const name = path.basename(decodeURIComponent(new URL(value).pathname));
    return name === '' || name === '/' ? undefined : name;
  } catch {
    return undefined;
  }
}

function baseMime(value: string | null | undefined): string | undefined {
  const mime = value?.split(';')[0]?.trim().toLowerCase();
  return mime === undefined || mime === '' ? undefined : mime;
}

export async function readInput(source: string, options: ReadInputOptions = {}): Promise<ReadInput> {
  if (/^https?:\/\//i.test(source)) {
    const fetchImpl = options.fetch ?? fetch;
    const response = await fetchImpl(source, {
      headers: { 'user-agent': options.userAgent ?? 'anytox' },
      signal: AbortSignal.timeout(options.timeoutMs ?? INPUT_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`Request failed (${response.status} ${response.statusText})`.trim());
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      source,
      name: urlName(source),
      bytes,
      text: decodeUtf8(bytes),
      url: source,
      mime: baseMime(response.headers.get('content-type')),
    };
  }

  if (source === '-') {
    const chunks: Array<string | Uint8Array> = [];
    const stream = options.stdin ?? process.stdin;
    for await (const chunk of stream as AsyncIterable<string | Uint8Array>) {
      chunks.push(chunk);
    }
    const bytes = toBytes(chunks);
    return { source, bytes, text: decodeUtf8(bytes) };
  }

  const bytes = new Uint8Array(await readFile(path.resolve(source)));
  return {
    source,
    name: path.basename(source),
    bytes,
    text: decodeUtf8(bytes),
  };
}

export function slugify(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'document' : slug;
}

function isFileInput(input: string): boolean {
  return input !== '-' && !/^https?:\/\//i.test(input);
}

function canonicalPath(file: string): string {
  const absolute = path.resolve(file);
  try {
    return realpathSync(absolute);
  } catch {
    try {
      return path.join(realpathSync(path.dirname(absolute)), path.basename(absolute));
    } catch {
      return absolute;
    }
  }
}

function assertNotInput(input: string, output: string): void {
  if (isFileInput(input) && canonicalPath(input) === canonicalPath(output)) {
    throw new Error(`Refusing to overwrite input file: ${input}`);
  }
}

export function resolveOutputPath(
  input: string,
  title: string,
  output?: string,
  cwd: string = process.cwd(),
  extension = '.html',
): string {
  if (output !== undefined && output !== '') {
    const resolved = path.resolve(cwd, output);
    assertNotInput(input, resolved);
    return resolved;
  }

  const fileInput = isFileInput(input);
  const base = fileInput
    ? path.basename(input).replace(/\.[^.]+$/, '')
    : slugify(title);
  const directory = fileInput ? path.dirname(path.resolve(cwd, input)) : cwd;
  const name = base === '' ? 'document' : base;
  let resolved = path.resolve(directory, `${name}${extension}`);
  if (fileInput && canonicalPath(path.resolve(cwd, input)) === canonicalPath(resolved)) {
    resolved = path.resolve(directory, `${name}.anytox${extension}`);
  }
  assertNotInput(input, resolved);
  return resolved;
}

function dataUri(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

function imageMime(file: string): string | undefined {
  return IMAGE_MIME[path.extname(file).toLowerCase()];
}

function isExternalSource(src: string): boolean {
  return /^(?:data:|asset:|https?:)/i.test(src) || src.startsWith('//');
}

function localPath(root: string, src: string): string {
  if (path.isAbsolute(src) || path.win32.isAbsolute(src)) {
    throw new Error(`Absolute image paths are not allowed: ${src}`);
  }

  const clean = src.split(/[?#]/, 1)[0];
  const full = path.resolve(root, clean);
  const relative = path.relative(root, full);
  if (relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Image path escapes the input directory: ${src}`);
  }
  return full;
}

function uniqueAssetName(name: string, assets: Record<string, string>, value: string): string {
  if (assets[name] === undefined || assets[name] === value) {
    return name;
  }

  const extension = path.extname(name);
  const stem = name.slice(0, name.length - extension.length);
  let index = 2;
  while (assets[`${stem}-${index}${extension}`] !== undefined) {
    index += 1;
  }
  return `${stem}-${index}${extension}`;
}

export async function embedLocalImages(
  doc: Doc,
  inputPath: string,
  options: EmbedImagesOptions = {},
): Promise<Doc> {
  const next = structuredClone(doc);
  const warnings = options.warn ?? (() => undefined);
  const root = path.dirname(path.resolve(inputPath));
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
  const assets: Record<string, string> = { ...(next.assets ?? {}) };
  const keptSections = [];

  for (const section of next.sections) {
    const blocks: Block[] = [];

    for (const block of section.blocks) {
      if (block.t !== 'img' || isExternalSource(block.src)) {
        blocks.push(block);
        continue;
      }

      const full = localPath(root, block.src);
      const mime = imageMime(full);
      if (mime === undefined) {
        warnings(`Skipped unsupported image type: ${block.src}`);
        continue;
      }

      let size = 0;
      try {
        size = (await stat(full)).size;
      } catch {
        warnings(`Skipped missing image: ${block.src}`);
        continue;
      }

      if (size > maxBytes) {
        warnings(`Skipped image larger than ${Math.round(maxBytes / (1024 * 1024))} MB: ${block.src}`);
        continue;
      }

      const bytes = new Uint8Array(await readFile(full));
      const value = dataUri(mime, bytes);
      const name = uniqueAssetName(path.basename(full), assets, value);
      assets[name] = value;
      blocks.push({ ...block, src: `asset:${name}` });
    }

    keptSections.push({ ...section, blocks });
  }

  next.sections = keptSections;
  if (Object.keys(assets).length > 0) {
    next.assets = assets;
  }
  return next;
}

export async function embedRemoteImages(doc: Doc, options: EmbedImagesOptions = {}): Promise<Doc> {
  const next = structuredClone(doc);
  const warnings = options.warn ?? (() => undefined);
  const fetchImpl = options.fetch ?? fetch;
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
  const timeoutMs = options.timeoutMs ?? REMOTE_IMAGE_TIMEOUT_MS;

  for (const section of next.sections) {
    for (const block of section.blocks) {
      if (block.t !== 'img' || !/^https:/i.test(block.src)) {
        continue;
      }

      try {
        const response = await fetchImpl(block.src, {
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const mime = baseMime(response.headers.get('content-type')) ?? '';
        if (!mime.startsWith('image/')) {
          throw new Error(`not an image (${mime === '' ? 'unknown content type' : mime})`);
        }

        const length = Number(response.headers.get('content-length'));
        if (Number.isFinite(length) && length > maxBytes) {
          throw new Error(`image is larger than ${Math.round(maxBytes / (1024 * 1024))} MB`);
        }

        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength > maxBytes) {
          throw new Error(`image is larger than ${Math.round(maxBytes / (1024 * 1024))} MB`);
        }

        block.src = dataUri(mime, bytes);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        warnings(`Could not embed remote image ${block.src}: ${detail}`);
      }
    }
  }

  return next;
}
