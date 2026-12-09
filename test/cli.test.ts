import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  embedLocalImages,
  embedRemoteImages,
  readInput,
  resolveOutputPath,
} from '../src/cli-lib.js';
import { extractDoc } from '../src/extract.js';
import { importMarkdown } from '../src/import/markdown.js';
import { validate } from '../src/schema.js';
import type { Doc } from '../src/schema.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const CLI = path.join(ROOT, 'dist', 'cli.js');

interface RunOptions {
  cwd?: string;
  input?: string;
  env?: NodeJS.ProcessEnv;
  clearAiKeys?: boolean;
}

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'anytox-cli-'));
  dirs.push(dir);
  return dir;
}

function run(args: string[], options: RunOptions = {}): RunResult {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
  if (options.clearAiKeys === true) {
    delete env.ANYTOX_API_KEY;
    delete env.AGNES_API_KEY;
    delete env.OPENROUTER_API_KEY;
  }
  Object.assign(env, options.env);

  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: options.cwd ?? ROOT,
    input: options.input,
    env,
    encoding: 'utf8',
    timeout: 30_000,
  });

  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('cli conversions', () => {
  it('writes the output next to a file input by default', () => {
    const dir = tempDir();
    const sourceDir = path.join(dir, 'source');
    mkdirSync(sourceDir);
    const input = path.join(sourceDir, 'note.md');
    writeFileSync(input, '# Hello\n\n## Intro\n\nWorld with **bold** text.\n');

    const result = run([input], { cwd: dir });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Wrote');

    const output = path.join(sourceDir, 'note.html');
    expect(existsSync(output)).toBe(true);
    expect(existsSync(path.join(dir, 'note.html'))).toBe(false);
    const doc = extractDoc(readFileSync(output, 'utf8'));
    expect(doc.title).toBe('Hello');
    expect(doc.sections[0].heading).toBe('Intro');
    expect(validate(doc)).toEqual([]);
  });

  it('keeps explicit relative output paths relative to the current directory', () => {
    const dir = tempDir();
    const sourceDir = path.join(dir, 'source');
    mkdirSync(sourceDir);
    const input = path.join(sourceDir, 'note.md');
    writeFileSync(input, '# Hello\n\nBody.\n');

    const result = run([input, '-o', 'custom.html'], { cwd: dir });
    expect(result.status).toBe(0);
    expect(existsSync(path.join(dir, 'custom.html'))).toBe(true);
    expect(existsSync(path.join(sourceDir, 'custom.html'))).toBe(false);
  });

  it('converts csv with the deck view and ink theme', () => {
    const dir = tempDir();
    const input = path.join(dir, 'yearly.csv');
    writeFileSync(input, 'year,revenue\n2020,10\n2021,20\n2022,30\n');
    const output = path.join(dir, 'out.html');

    const result = run([input, '--deck', '--theme', 'ink', '-o', output], { cwd: dir });
    expect(result.status).toBe(0);

    const doc = extractDoc(readFileSync(output, 'utf8'));
    expect(doc.view).toBe('deck');
    expect(doc.theme).toBe('ink');
    expect(doc.sections[0].blocks.some((block) => block.t === 'table')).toBe(true);
    expect(validate(doc)).toEqual([]);
  });

  it('prints valid Doc JSON with --json', () => {
    const dir = tempDir();
    const input = path.join(dir, 'report.md');
    writeFileSync(input, '# Report\n\n## Part\n\nBody.\n');

    const result = run([input, '--json'], { cwd: dir });
    expect(result.status).toBe(0);
    const doc = JSON.parse(result.stdout) as Doc;
    expect(doc.title).toBe('Report');
    expect(validate(doc)).toEqual([]);
  });

  it('round trips through extract and md', () => {
    const dir = tempDir();
    const input = path.join(dir, 'round.md');
    writeFileSync(input, '# Round Trip\n\n## Section\n\nSome text.\n');
    const html = path.join(dir, 'round.html');
    expect(run([input, '-o', html], { cwd: dir }).status).toBe(0);

    const json = path.join(dir, 'round.json');
    const extract = run(['extract', html, '-o', json], { cwd: dir });
    expect(extract.status).toBe(0);
    const doc = JSON.parse(readFileSync(json, 'utf8')) as Doc;
    expect(doc.title).toBe('Round Trip');
    expect(validate(doc)).toEqual([]);

    const markdown = path.join(dir, 'round.md.out');
    const md = run(['md', html, '-o', markdown], { cwd: dir });
    expect(md.status).toBe(0);
    const text = readFileSync(markdown, 'utf8');
    expect(text).toContain('## Section');
    expect(importMarkdown(text).sections[0].heading).toBe('Section');
  });

  it('reads markdown from stdin and uses the title as the output slug', () => {
    const dir = tempDir();
    const result = run(['-'], {
      cwd: dir,
      input: '# Stdin Title\n\n## Part\n\nBody from stdin.\n',
    });
    expect(result.status).toBe(0);

    const output = path.join(dir, 'stdin-title.html');
    expect(existsSync(output)).toBe(true);
    expect(extractDoc(readFileSync(output, 'utf8')).title).toBe('Stdin Title');
  });

  it('refuses to overwrite the input file', () => {
    const dir = tempDir();
    const input = path.join(dir, 'report.md');
    writeFileSync(input, '# Keep\n\nBody.\n');

    const result = run([input, '-o', input], { cwd: dir });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/overwrite/i);
    expect(readFileSync(input, 'utf8')).toContain('# Keep');

    const htmlInput = path.join(dir, 'same.html');
    writeFileSync(htmlInput, '<!doctype html><html><body>Old</body></html>');
    const defaultOutput = run([htmlInput], { cwd: dir });
    expect(defaultOutput.status).toBe(0);
    expect(readFileSync(htmlInput, 'utf8')).toContain('Old');
    expect(existsSync(path.join(dir, 'same.anytox.html'))).toBe(true);
  });

  it('rejects local image paths that escape the input directory', () => {
    const dir = tempDir();
    const docs = path.join(dir, 'docs');
    mkdirSync(docs);
    writeFileSync(path.join(dir, 'secret.png'), Buffer.from('secret'));
    const input = path.join(docs, 'note.md');
    writeFileSync(input, '![x](../secret.png)\n');
    const output = path.join(dir, 'out.html');

    const result = run([input, '-o', output], { cwd: dir });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/escapes|outside|absolute/i);
    expect(existsSync(output)).toBe(false);
  });

  it('reports a missing AI key', () => {
    const dir = tempDir();
    const input = path.join(dir, 'ai.md');
    writeFileSync(input, '# AI\n\n## Part\n\nBody.\n');

    const result = run(
      [input, '--ai', '--provider', 'openrouter', '--model', 'some/model', '-o', path.join(dir, 'ai.html')],
      { cwd: dir, clearAiKeys: true },
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('ANYTOX_API_KEY');
    expect(result.stderr).toContain('OPENROUTER_API_KEY');
    expect(result.stderr).not.toContain('AGNES_API_KEY');
  });

  it('asks for a provider when --ai has none', () => {
    const dir = tempDir();
    const input = path.join(dir, 'ai.md');
    writeFileSync(input, '# AI\n\n## Part\n\nBody.\n');
    const output = path.join(dir, 'ai.html');

    const result = run([input, '--ai', '-o', output], {
      cwd: dir,
      clearAiKeys: true,
      env: { ANYTOX_API_KEY: 'sk-test', AGNES_API_KEY: 'agnes-test' },
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--provider');
    expect(result.stderr).toContain('--model');
    expect(result.stderr).toContain('ANYTOX_API_KEY');
    expect(result.stderr).not.toMatch(/agnes/i);
    expect(existsSync(output)).toBe(false);
  });

  it('treats --base-url without --provider as an OpenAI-compatible service', () => {
    const dir = tempDir();
    const input = path.join(dir, 'ai.md');
    writeFileSync(input, '# AI\n\n## Part\n\nBody.\n');

    const result = run([input, '--ai', '--base-url', 'https://api.example.test/v1', '-o', path.join(dir, 'ai.html')], {
      cwd: dir,
      clearAiKeys: true,
      env: { ANYTOX_API_KEY: 'sk-test' },
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Missing model');
    expect(result.stderr).toContain('openai-compatible');
  });

  it('reads AGNES_API_KEY only for the agnes provider', () => {
    const dir = tempDir();
    const input = path.join(dir, 'ai.md');
    writeFileSync(input, '# AI\n\n## Part\n\nBody.\n');
    const args = (provider: string): string[] => [
      input, '--ai', '--provider', provider, '--model', 'm', '--base-url', 'http://127.0.0.1:9/v1', '-o', path.join(dir, 'ai.html'),
    ];

    const other = run(args('openai-compatible'), { cwd: dir, clearAiKeys: true, env: { AGNES_API_KEY: 'agnes-test' } });
    expect(other.status).toBe(2);
    expect(other.stderr).toContain('Missing API key');

    const agnes = run(args('agnes'), { cwd: dir, clearAiKeys: true, env: { AGNES_API_KEY: 'agnes-test' } });
    expect(agnes.stderr).not.toContain('Missing API key');
  });

  it('rejects an unknown provider with the valid choices', () => {
    const dir = tempDir();
    const input = path.join(dir, 'ai.md');
    writeFileSync(input, '# AI\n\n## Part\n\nBody.\n');

    const result = run([input, '--ai', '--provider', 'nope'], { cwd: dir, clearAiKeys: true });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Unknown provider: nope');
    expect(result.stderr).toContain('openrouter');
  });

  it('skips AI for CSV input without requiring a key', () => {
    const dir = tempDir();
    const input = path.join(dir, 'table.csv');
    writeFileSync(input, 'year,revenue\n2020,10\n2021,20\n2022,30\n');
    const output = path.join(dir, 'table.html');

    const result = run([input, '--ai', '-o', output], { cwd: dir, clearAiKeys: true });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain('AI mode is not needed for tables; using the data as is.');
    const doc = extractDoc(readFileSync(output, 'utf8'));
    expect(doc.sections[0].blocks.some((block) => block.t === 'table')).toBe(true);
  });

  it('shows usage for unknown flags', () => {
    const dir = tempDir();
    const result = run(['--not-a-flag'], { cwd: dir });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Usage:');
  });

  it('prints help and version', () => {
    const help = run(['--help']);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('anytox extract');

    const version = run(['--version']);
    expect(version.status).toBe(0);
    expect(version.stdout.trim()).toBe('1.0.2');

    const shortVersion = run(['-v']);
    expect(shortVersion.status).toBe(0);
    expect(shortVersion.stdout.trim()).toBe('1.0.2');
  });
});

describe('cli browser export', () => {
  it.skipIf(process.platform === 'win32')('rejects invalid PNG dimensions before launching', () => {
    const dir = tempDir();
    const input = path.join(dir, 'deck.html');
    writeFileSync(input, '<!doctype html><html><body>Deck</body></html>');
    const output = path.join(dir, 'slide.png');

    const result = run(['png', input, '--width', '0', '-o', output], { cwd: dir });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Invalid width: 0');
    expect(existsSync(output)).toBe(false);
  });

  it.skipIf(process.platform !== 'linux')('reports a missing browser', () => {
    const dir = tempDir();
    const input = path.join(dir, 'deck.html');
    writeFileSync(input, '<!doctype html><html><body>Deck</body></html>');

    const result = run(['pdf', input], {
      cwd: dir,
      env: { ANYTOX_BROWSER: '', PATH: dir },
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toBe(
      'anytox: PDF and PNG export need Chrome, Edge or Chromium. Set ANYTOX_BROWSER to its path.\n',
    );
  });

  it('rejects an invalid PDF paper size before launching a browser', () => {
    const dir = tempDir();
    const input = path.join(dir, 'deck.html');
    writeFileSync(input, '<!doctype html><html><body>Deck</body></html>');
    const output = path.join(dir, 'deck.pdf');

    const result = run(['pdf', input, '--paper', 'legal', '-o', output], {
      cwd: dir,
      env: { ANYTOX_BROWSER: path.join(dir, 'not-launched') },
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Invalid paper: legal');
    expect(existsSync(output)).toBe(false);
  });

  it('rejects slide zero before launching a browser', () => {
    const dir = tempDir();
    const input = path.join(dir, 'deck.html');
    writeFileSync(input, '<!doctype html><html><body>Deck</body></html>');
    const output = path.join(dir, 'slide-0.png');

    const result = run(['png', input, '--slide', '0', '-o', output], { cwd: dir });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Invalid slide: 0');
    expect(existsSync(output)).toBe(false);
  });

  it('reports a missing local file for PDF and PNG export', () => {
    const dir = tempDir();
    const missing = path.join(dir, 'missing.html');

    const pdf = run(['pdf', missing, '-o', path.join(dir, 'missing.pdf')], { cwd: dir });
    expect(pdf.status).toBe(2);
    expect(pdf.stderr).toContain('File not found:');
    expect(pdf.stderr).toContain('missing.html');

    const png = run(['png', missing, '-o', path.join(dir, 'missing.png')], { cwd: dir });
    expect(png.status).toBe(2);
    expect(png.stderr).toContain('File not found:');
    expect(png.stderr).toContain('missing.html');
  });
});

describe('cli helpers', () => {
  it('resolves default and explicit output paths', () => {
    const dir = tempDir();
    const other = path.join(dir, 'other');
    mkdirSync(other);
    expect(resolveOutputPath(path.join(dir, 'report.md'), 'Report', undefined, dir)).toBe(
      path.join(dir, 'report.html'),
    );
    expect(resolveOutputPath(path.join(other, 'report.md'), 'Report', undefined, dir)).toBe(
      path.join(other, 'report.html'),
    );
    expect(resolveOutputPath(path.join('other', 'report.md'), 'Report', undefined, dir)).toBe(
      path.join(other, 'report.html'),
    );
    expect(resolveOutputPath('-', 'Stdin Title!', undefined, dir)).toBe(
      path.join(dir, 'stdin-title.html'),
    );
    expect(resolveOutputPath('https://example.test/a/b', 'Remote', undefined, dir)).toBe(
      path.join(dir, 'remote.html'),
    );
    expect(resolveOutputPath(path.join(other, 'a.md'), 'A', 'custom.html', dir)).toBe(
      path.join(dir, 'custom.html'),
    );
    expect(resolveOutputPath('-', '!!!', undefined, dir)).toBe(path.join(dir, 'document.html'));
    expect(resolveOutputPath(path.join(other, 'page.html'), 'Page', undefined, dir)).toBe(
      path.join(other, 'page.anytox.html'),
    );
    expect(resolveOutputPath(path.join(other, '.md'), 'Dot', undefined, dir)).toBe(
      path.join(other, 'document.html'),
    );
    expect(() => resolveOutputPath(path.join(dir, 'a.md'), 'A', 'a.md', dir)).toThrow(/overwrite/i);
  });

  it('reads files, stdin, and URLs as UTF-8', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'bom.md');
    writeFileSync(file, '\uFEFF# BOM\n\nBody.\n');
    const fromFile = await readInput(file);
    expect(fromFile.name).toBe('bom.md');
    expect(fromFile.text.startsWith('# BOM')).toBe(true);

    const fromStdin = await readInput('-', {
      stdin: Readable.from([Buffer.from('\uFEFFstdin text')]),
    });
    expect(fromStdin.text).toBe('stdin text');

    const fromStringStdin = await readInput('-', { stdin: Readable.from(['string ', 'stdin']) });
    expect(fromStringStdin.text).toBe('string stdin');

    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const fetchStub = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      if (String(url).endsWith('/')) {
        return new Response('root', { status: 200, headers: { 'content-type': '' } });
      }
      if (String(url).includes('%E0%A4%A')) {
        return new Response('bad name', { status: 200 });
      }
      return new Response('remote text', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }) as typeof fetch;

    const fromUrl = await readInput('https://example.test/path/doc.txt', {
      fetch: fetchStub,
      userAgent: 'anytox/9.9.9',
    });
    expect(fromUrl.name).toBe('doc.txt');
    expect(fromUrl.mime).toBe('text/plain');
    expect(fromUrl.text).toBe('remote text');
    expect(fromUrl.url).toBe('https://example.test/path/doc.txt');
    expect(requests[0].init?.headers).toMatchObject({ 'user-agent': 'anytox/9.9.9' });

    const rootUrl = await readInput('https://example.test/', { fetch: fetchStub });
    expect(rootUrl.name).toBeUndefined();
    expect(rootUrl.mime).toBeUndefined();

    const malformed = await readInput('https://example.test/%E0%A4%A', { fetch: fetchStub });
    expect(malformed.name).toBeUndefined();
  });

  it('falls back to process.stdin when no stdin option is given', async () => {
    const original = Object.getOwnPropertyDescriptor(process, 'stdin');
    Object.defineProperty(process, 'stdin', {
      value: Readable.from(['process stdin text']),
      configurable: true,
      writable: true,
    });

    try {
      const input = await readInput('-');
      expect(input.text).toBe('process stdin text');
    } finally {
      if (original !== undefined) {
        Object.defineProperty(process, 'stdin', original);
      }
    }
  });

  it('reports failed URL requests', async () => {
    const fetchStub = (async () => new Response('nope', { status: 404, statusText: 'Not Found' })) as typeof fetch;
    await expect(readInput('https://example.test/missing', { fetch: fetchStub })).rejects.toThrow(
      /Request failed \(404/,
    );
  });

  it('embeds local images and skips oversized ones', async () => {
    const dir = tempDir();
    const input = path.join(dir, 'doc.md');
    writeFileSync(path.join(dir, 'pic.png'), Buffer.from('p'));
    writeFileSync(path.join(dir, 'big.png'), Buffer.from('too-big'));

    const doc: Doc = {
      v: 1,
      title: 'Images',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'img', src: 'pic.png' },
            { t: 'img', src: 'big.png' },
          ],
        },
      ],
    };
    const warnings: string[] = [];
    const embedded = await embedLocalImages(doc, input, {
      warn: (message) => warnings.push(message),
      maxBytes: 4,
    });

    expect(embedded.assets?.['pic.png']).toMatch(/^data:image\/png;base64,/);
    expect(embedded.sections[0].blocks[0]).toMatchObject({ t: 'img', src: 'asset:pic.png' });
    expect(embedded.sections[0].blocks).toHaveLength(1);
    expect(warnings.some((message) => /larger than/i.test(message))).toBe(true);
  });

  it('handles image name collisions and missing or unsupported files', async () => {
    const dir = tempDir();
    const input = path.join(dir, 'doc.md');
    mkdirSync(path.join(dir, 'a'));
    mkdirSync(path.join(dir, 'b'));
    writeFileSync(path.join(dir, 'pic.png'), Buffer.from('root'));
    writeFileSync(path.join(dir, 'a', 'pic.png'), Buffer.from('alpha'));
    writeFileSync(path.join(dir, 'b', 'pic.png'), Buffer.from('beta'));

    const doc: Doc = {
      v: 1,
      title: 'Collisions',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'p', text: 'Text stays.' },
            { t: 'img', src: 'https://example.test/remote.png' },
            { t: 'img', src: 'pic.png' },
            { t: 'img', src: 'a/pic.png' },
            { t: 'img', src: 'b/pic.png' },
            { t: 'img', src: 'pic.png' },
            { t: 'img', src: 'notes.bmp' },
            { t: 'img', src: 'missing.png' },
          ],
        },
      ],
    };

    const warnings: string[] = [];
    const embedded = await embedLocalImages(doc, input, {
      warn: (message) => warnings.push(message),
    });

    expect(Object.keys(embedded.assets ?? {}).sort()).toEqual(['pic-2.png', 'pic-3.png', 'pic.png']);
    expect(embedded.sections[0].blocks).toHaveLength(6);
    expect(embedded.sections[0].blocks[2]).toMatchObject({ t: 'img', src: 'asset:pic.png' });
    expect(embedded.sections[0].blocks[5]).toMatchObject({ t: 'img', src: 'asset:pic.png' });
    expect(warnings.some((message) => /unsupported/i.test(message))).toBe(true);
    expect(warnings.some((message) => /missing/i.test(message))).toBe(true);
  });

  it('leaves documents without local images untouched', async () => {
    const dir = tempDir();
    const doc: Doc = {
      v: 1,
      title: 'Remote only',
      sections: [{ id: 's1', blocks: [{ t: 'img', src: 'https://example.test/a.png' }] }],
    };
    const embedded = await embedLocalImages(doc, path.join(dir, 'doc.md'));
    expect(embedded.assets).toBeUndefined();
    expect(embedded.sections[0].blocks[0]).toMatchObject({
      t: 'img',
      src: 'https://example.test/a.png',
    });
  });

  it('rejects absolute and escaping local image paths', async () => {
    const dir = tempDir();
    const input = path.join(dir, 'doc.md');
    const absolute: Doc = {
      v: 1,
      title: 'Absolute',
      sections: [{ id: 's1', blocks: [{ t: 'img', src: '/etc/passwd' }] }],
    };
    await expect(embedLocalImages(absolute, input)).rejects.toThrow(/Absolute image paths/i);

    const escaping: Doc = {
      v: 1,
      title: 'Escaping',
      sections: [{ id: 's1', blocks: [{ t: 'img', src: '../secret.png' }] }],
    };
    await expect(embedLocalImages(escaping, input)).rejects.toThrow(/escapes/i);
  });

  it('embeds remote images and keeps failures linked', async () => {
    const doc: Doc = {
      v: 1,
      title: 'Remote',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'img', src: 'https://example.test/ok.png' },
            { t: 'img', src: 'https://example.test/text' },
          ],
        },
      ],
    };

    const fetchStub = (async (url: string | URL | Request) => {
      if (String(url).endsWith('ok.png')) {
        return new Response('png', { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return new Response('text', { status: 200, headers: { 'content-type': 'text/plain' } });
    }) as typeof fetch;

    const warnings: string[] = [];
    const embedded = await embedRemoteImages(doc, {
      fetch: fetchStub,
      warn: (message) => warnings.push(message),
    });

    const [ok, failed] = embedded.sections[0].blocks;
    expect(ok).toMatchObject({ t: 'img' });
    expect(ok.t === 'img' ? ok.src : '').toMatch(/^data:image\/png;base64,/);
    expect(failed).toMatchObject({ t: 'img', src: 'https://example.test/text' });
    expect(warnings).toHaveLength(1);
  });

  it('uses the default warn and fetch when no options are given', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;

    try {
      const doc: Doc = {
        v: 1,
        title: 'No options',
        sections: [{ id: 's1', blocks: [{ t: 'img', src: 'https://example.test/a.png' }] }],
      };
      const embedded = await embedRemoteImages(doc);
      expect(embedded.sections[0].blocks[0]).toMatchObject({
        t: 'img',
        src: 'https://example.test/a.png',
      });
    } finally {
      globalThis.fetch = original;
    }
  });

  it('uses the default warn callback for missing local images', async () => {
    const dir = tempDir();
    const doc: Doc = {
      v: 1,
      title: 'Missing',
      sections: [{ id: 's1', blocks: [{ t: 'img', src: 'missing.png' }] }],
    };
    const embedded = await embedLocalImages(doc, path.join(dir, 'doc.md'));
    expect(embedded.sections[0].blocks).toHaveLength(0);
  });

  it('warns when a remote response has no content type', async () => {
    const doc: Doc = {
      v: 1,
      title: 'No content type',
      sections: [{ id: 's1', blocks: [{ t: 'img', src: 'https://example.test/blob.bin' }] }],
    };
    const fetchStub = (async () => new Response(new Uint8Array(0), { status: 200 })) as typeof fetch;
    const warnings: string[] = [];
    const embedded = await embedRemoteImages(doc, {
      fetch: fetchStub,
      warn: (message) => warnings.push(message),
    });

    expect(embedded.sections[0].blocks[0]).toMatchObject({
      t: 'img',
      src: 'https://example.test/blob.bin',
    });
    expect(warnings.some((message) => /unknown content type/.test(message))).toBe(true);
  });

  it('falls back to the global fetch when no fetch option is given', async () => {
    const original = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response('from global fetch', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      });
    }) as typeof fetch;

    try {
      const input = await readInput('https://example.test/global.txt');
      expect(input.text).toBe('from global fetch');
      expect(calls).toEqual(['https://example.test/global.txt']);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('keeps remote images on HTTP, size, type, and network failures', async () => {
    const doc: Doc = {
      v: 1,
      title: 'Remote failures',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'img', src: 'data:image/png;base64,AA' },
            { t: 'img', src: 'https://example.test/404.png' },
            { t: 'img', src: 'https://example.test/header-big.png' },
            { t: 'img', src: 'https://example.test/body-big.png' },
            { t: 'img', src: 'https://example.test/notype.png' },
            { t: 'img', src: 'https://example.test/throw.png' },
          ],
        },
      ],
    };

    const fetchStub = (async (url: string | URL | Request) => {
      const value = String(url);
      if (value.endsWith('404.png')) {
        return new Response('missing', { status: 404 });
      }
      if (value.endsWith('header-big.png')) {
        return new Response('x', {
          status: 200,
          headers: { 'content-type': 'image/png', 'content-length': '99999' },
        });
      }
      if (value.endsWith('body-big.png')) {
        return new Response('12345', { status: 200, headers: { 'content-type': 'image/png' } });
      }
      if (value.endsWith('notype.png')) {
        return new Response('x', { status: 200, headers: { 'content-length': '1' } });
      }
      throw 'network down';
    }) as typeof fetch;

    const warnings: string[] = [];
    const embedded = await embedRemoteImages(doc, {
      fetch: fetchStub,
      warn: (message) => warnings.push(message),
      maxBytes: 4,
    });

    expect(embedded.sections[0].blocks[0]).toMatchObject({ t: 'img', src: 'data:image/png;base64,AA' });
    expect(embedded.sections[0].blocks[1]).toMatchObject({ t: 'img', src: 'https://example.test/404.png' });
    expect(warnings).toHaveLength(5);
    expect(warnings.some((message) => /HTTP 404/.test(message))).toBe(true);
    expect(warnings.some((message) => /larger than/.test(message))).toBe(true);
    expect(warnings.some((message) => /not an image/.test(message))).toBe(true);
    expect(warnings.some((message) => /network down/.test(message))).toBe(true);
  });
});
