import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractDoc } from '../src/extract.js';
import { runMcpServer } from '../src/mcp.js';
import { THEMES, validate } from '../src/schema.js';
import type { Doc } from '../src/schema.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const CLI = path.join(ROOT, 'dist', 'cli.js');

interface RpcError {
  code: number;
  message: string;
}

interface RpcResponse {
  jsonrpc?: string;
  id?: unknown;
  result?: unknown;
  error?: RpcError;
}

interface TextContent {
  type: string;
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

interface TestServer {
  request: (method: string, params?: unknown) => Promise<RpcResponse>;
  send: (message: unknown) => void;
  sendLine: (line: string) => void;
  next: () => Promise<RpcResponse>;
  stderr: () => string;
  close: () => Promise<void>;
}

function startServer(cwd: string): TestServer {
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [CLI, 'mcp'], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const reader = createInterface({ input: child.stdout });
  const queued: string[] = [];
  const waiters: Array<(line: string) => void> = [];
  let stderr = '';

  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });
  reader.on('line', (line) => {
    const waiter = waiters.shift();
    if (waiter !== undefined) {
      waiter(line);
    } else {
      queued.push(line);
    }
  });

  let counter = 0;

  const next = (): Promise<RpcResponse> =>
    new Promise((resolve, reject) => {
      const line = queued.shift();
      if (line !== undefined) {
        resolve(JSON.parse(line) as RpcResponse);
        return;
      }
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for an MCP response. stderr: ${stderr}`));
      }, 10_000);
      waiters.push((value) => {
        clearTimeout(timer);
        resolve(JSON.parse(value) as RpcResponse);
      });
    });

  const sendLine = (line: string): void => {
    child.stdin.write(`${line}\n`);
  };

  return {
    request: async (method, params) => {
      counter += 1;
      const message: Record<string, unknown> = { jsonrpc: '2.0', id: counter, method };
      if (params !== undefined) {
        message.params = params;
      }
      sendLine(JSON.stringify(message));
      return next();
    },
    send: (message) => sendLine(JSON.stringify(message)),
    sendLine,
    next,
    stderr: () => stderr,
    close: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        child.once('exit', () => resolve());
        child.stdin.end();
        child.kill();
      }),
  };
}

function toolResult(response: RpcResponse): ToolResult {
  return response.result as ToolResult;
}

function toolText(response: RpcResponse): string {
  return toolResult(response).content[0].text;
}

describe('mcp server', () => {
  let dir: string;
  let server: TestServer;

  beforeAll(() => {
    spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 120_000,
    });
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'anytox-mcp-')));
    writeFileSync(
      path.join(dir, 'report.md'),
      '# Report Title\n\n## Intro\n\nBody with **bold** text.\n',
    );
    server = startServer(dir);
  }, 120_000);

  afterAll(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('initializes with a supported protocol version and falls back otherwise', async () => {
    const supported = await server.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(supported.result).toMatchObject({
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'anytox', version: '1.0.0' },
    });

    const fallback = await server.request('initialize', { protocolVersion: '2020-01-01' });
    expect((fallback.result as { protocolVersion: string }).protocolVersion).toBe('2025-06-18');

    const defaulted = await server.request('initialize');
    expect((defaulted.result as { protocolVersion: string }).protocolVersion).toBe('2025-06-18');
  });

  it('ignores the initialized notification and answers ping', async () => {
    server.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    const pong = await server.request('ping');
    expect(pong.result).toEqual({});
  });

  it('lists the four tools with schemas built from THEMES', async () => {
    const response = await server.request('tools/list');
    const tools = (response.result as { tools: ToolDefinition[] }).tools;
    expect(tools.map((tool) => tool.name)).toEqual([
      'convert',
      'to_markdown',
      'get_doc',
      'update_doc',
    ]);

    const convert = tools.find((tool) => tool.name === 'convert');
    expect(convert).toBeDefined();
    const properties = (convert?.inputSchema as {
      properties: Record<string, { enum?: string[] }>;
    }).properties;
    expect(properties.theme.enum).toEqual([...THEMES]);
    expect(properties.format.enum).toEqual(['markdown', 'csv', 'text', 'html']);
    expect(properties.view.enum).toEqual(['page', 'deck']);
  });

  it('converts a file relative to the working directory', async () => {
    const response = await server.request('tools/call', {
      name: 'convert',
      arguments: { input: 'report.md' },
    });
    const result = toolResult(response);
    expect(result.isError).toBeUndefined();

    const output = path.join(dir, 'report.html');
    const text = result.content[0].text;
    expect(text).toContain(`Wrote ${output}`);
    expect(text).toContain('Title: Report Title');
    expect(text).toContain('Sections: 1');
    expect(text).toMatch(/Size: \d/);

    const doc = extractDoc(readFileSync(output, 'utf8'));
    expect(doc.title).toBe('Report Title');
    expect(validate(doc)).toEqual([]);
  });

  it('converts raw text with format, theme, view, title, and output', async () => {
    const response = await server.request('tools/call', {
      name: 'convert',
      arguments: {
        text: 'year,value\n2020,1\n2021,2\n2022,3',
        format: 'csv',
        output: 'deck.html',
        theme: 'studio',
        view: 'deck',
        title: 'Deck Data',
      },
    });
    expect(toolResult(response).isError).toBeUndefined();

    const doc = extractDoc(readFileSync(path.join(dir, 'deck.html'), 'utf8'));
    expect(doc.title).toBe('Deck Data');
    expect(doc.theme).toBe('studio');
    expect(doc.view).toBe('deck');
    expect(doc.sections[0].blocks.some((block) => block.t === 'table')).toBe(true);
  });

  it('reports convert errors as tool errors', async () => {
    const missing = await server.request('tools/call', { name: 'convert', arguments: {} });
    expect(toolResult(missing).isError).toBe(true);
    expect(toolText(missing)).toContain('Provide input or text');

    const badFormat = await server.request('tools/call', {
      name: 'convert',
      arguments: { input: 'report.md', format: 'pdf' },
    });
    expect(toolResult(badFormat).isError).toBe(true);
    expect(toolText(badFormat)).toContain('format must be one of');

    const badTheme = await server.request('tools/call', {
      name: 'convert',
      arguments: { input: 'report.md', theme: 'neon' },
    });
    expect(toolResult(badTheme).isError).toBe(true);
    expect(toolText(badTheme)).toContain('theme must be one of');

    const badView = await server.request('tools/call', {
      name: 'convert',
      arguments: { input: 'report.md', view: 'scroll' },
    });
    expect(toolResult(badView).isError).toBe(true);
    expect(toolText(badView)).toContain('view must be page or deck');

    const stdin = await server.request('tools/call', {
      name: 'convert',
      arguments: { input: '-' },
    });
    expect(toolResult(stdin).isError).toBe(true);
    expect(toolText(stdin)).toContain('stdin is not available');
  });

  it('returns Markdown and Doc JSON from an AnyToX file', async () => {
    const output = path.join(dir, 'source.html');
    const converted = await server.request('tools/call', {
      name: 'convert',
      arguments: { input: 'report.md', output: 'source.html' },
    });
    expect(toolResult(converted).isError).toBeUndefined();

    const markdown = await server.request('tools/call', {
      name: 'to_markdown',
      arguments: { file: 'source.html' },
    });
    const text = toolText(markdown);
    expect(text).toContain('## Intro');
    expect(text).toContain('Body with **bold** text.');

    const got = await server.request('tools/call', {
      name: 'get_doc',
      arguments: { file: output },
    });
    const doc = JSON.parse(toolText(got)) as Doc;
    expect(doc.title).toBe('Report Title');
    expect(validate(doc)).toEqual([]);
  });

  it('reads and updates saved Doc JSON while keeping theme and view', async () => {
    const saved: Doc = {
      v: 1,
      title: 'Saved Doc',
      theme: 'ink',
      view: 'deck',
      sections: [{ id: 's1', heading: 'Intro', blocks: [{ t: 'p', text: 'Saved body.' }] }],
    };
    writeFileSync(path.join(dir, 'saved.json'), JSON.stringify(saved));

    const got = await server.request('tools/call', {
      name: 'get_doc',
      arguments: { file: 'saved.json' },
    });
    expect((JSON.parse(toolText(got)) as Doc).title).toBe('Saved Doc');

    const markdown = await server.request('tools/call', {
      name: 'to_markdown',
      arguments: { file: 'saved.json' },
    });
    expect(toolText(markdown)).toContain('Saved body.');

    const updated = await server.request('tools/call', {
      name: 'update_doc',
      arguments: {
        file: 'saved.json',
        doc: {
          v: 1,
          title: 'Edited Doc',
          sections: [{ id: 's1', heading: 'Next', blocks: [{ t: 'p', text: 'Changed.' }] }],
        },
      },
    });
    expect(toolResult(updated).isError).toBeUndefined();

    const next = JSON.parse(readFileSync(path.join(dir, 'saved.json'), 'utf8')) as Doc;
    expect(next.title).toBe('Edited Doc');
    expect(next.theme).toBe('ink');
    expect(next.view).toBe('deck');
    expect(validate(next)).toEqual([]);
  });

  it('rewrites AnyToX HTML and reports invalid updates', async () => {
    const converted = await server.request('tools/call', {
      name: 'convert',
      arguments: {
        input: 'report.md',
        output: 'update.html',
        theme: 'ink',
        view: 'deck',
      },
    });
    expect(toolResult(converted).isError).toBeUndefined();

    const updated = await server.request('tools/call', {
      name: 'update_doc',
      arguments: {
        file: 'update.html',
        doc: {
          v: 1,
          title: 'Updated HTML',
          sections: [{ id: 's1', heading: 'Next', blocks: [{ t: 'p', text: 'Fresh.' }] }],
        },
      },
    });
    expect(toolResult(updated).isError).toBeUndefined();

    const doc = extractDoc(readFileSync(path.join(dir, 'update.html'), 'utf8'));
    expect(doc.title).toBe('Updated HTML');
    expect(doc.theme).toBe('ink');
    expect(doc.view).toBe('deck');
    expect(validate(doc)).toEqual([]);

    const invalid = await server.request('tools/call', {
      name: 'update_doc',
      arguments: { file: 'update.html', doc: { v: 2, title: '', sections: [] } },
    });
    expect(toolResult(invalid).isError).toBe(true);
    expect(toolText(invalid)).toContain('/v');

    const notObject = await server.request('tools/call', {
      name: 'update_doc',
      arguments: { file: 'update.html', doc: [] },
    });
    expect(toolResult(notObject).isError).toBe(true);
    expect(toolText(notObject)).toContain('doc must be an object');
  });

  it('returns JSON-RPC errors for malformed and unknown messages', async () => {
    server.sendLine('{not json');
    const malformed = await server.next();
    expect(malformed.error?.code).toBe(-32700);
    expect(malformed.id).toBeNull();

    server.sendLine('42');
    const invalid = await server.next();
    expect(invalid.error?.code).toBe(-32600);

    const unknown = await server.request('does/not/exist');
    expect(unknown.error?.code).toBe(-32601);

    const missingName = await server.request('tools/call', {});
    expect(missingName.error?.code).toBe(-32602);

    const badArgs = await server.request('tools/call', { name: 'convert', arguments: [] });
    expect(badArgs.error?.code).toBe(-32602);

    const unknownTool = await server.request('tools/call', { name: 'nope', arguments: {} });
    expect(toolResult(unknownTool).isError).toBe(true);
    expect(toolText(unknownTool)).toContain('Unknown tool');

    server.sendLine('');
    const pong = await server.request('ping');
    expect(pong.result).toEqual({});
  });
});

class CaptureStream extends Writable {
  private readonly chunks: string[] = [];

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    this.chunks.push(chunk.toString());
    callback();
  }

  lines(): RpcResponse[] {
    return this.chunks
      .join('')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as RpcResponse);
  }
}

async function runSession(messages: unknown[], cwd?: string): Promise<RpcResponse[]> {
  const payload = `${messages
    .map((message) => (typeof message === 'string' ? message : JSON.stringify(message)))
    .join('\n')}\n`;
  const output = new CaptureStream();
  const original = process.cwd();
  if (cwd !== undefined) {
    process.chdir(cwd);
  }
  try {
    await runMcpServer(Readable.from([payload]), output);
  } finally {
    if (cwd !== undefined) {
      process.chdir(original);
    }
  }
  return output.lines();
}

describe('mcp in-process protocol', () => {
  it('handles protocol requests, notifications, and JSON-RPC errors', async () => {
    const responses = await runSession([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', method: 'notifications/other' },
      { jsonrpc: '2.0', id: 2, method: 'ping' },
      { jsonrpc: '2.0', id: 3, method: 'tools/list' },
      { jsonrpc: '2.0', id: 4, method: 'does/not/exist' },
      '{bad',
      '[]',
      { jsonrpc: '2.0', id: 5 },
      { jsonrpc: '2.0', id: {}, method: 'ping' },
      { jsonrpc: '2.0', method: 'does/not/exist' },
    ]);

    expect(responses).toHaveLength(8);
    expect((responses[0].result as { protocolVersion: string }).protocolVersion).toBe('2025-03-26');
    expect(responses[1].id).toBe(2);
    expect(responses[2].id).toBe(3);
    expect(responses[3].error?.code).toBe(-32601);
    expect(responses[4].error?.code).toBe(-32700);
    expect(responses[5].error?.code).toBe(-32600);
    expect(responses[6].error?.code).toBe(-32600);
    expect(responses[7].id).toBeNull();
    expect(responses[7].result).toEqual({});
  });
});

describe('mcp in-process tools', () => {
  it('writes default output next to file input and in the current directory otherwise', async () => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'anytox-mcp-default-')));
    try {
      const nested = path.join(dir, 'nested');
      mkdirSync(nested);
      writeFileSync(path.join(nested, 'doc.md'), '# Nested\n\nNested body.\n');

      const responses = await runSession(
        [
          {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'convert', arguments: { input: 'nested/doc.md' } },
          },
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: {
              name: 'convert',
              arguments: { input: 'https://example.test/remote.md', text: '# Remote\n\nRemote body.' },
            },
          },
        ],
        dir,
      );

      const byId = new Map(responses.map((response) => [response.id as number, response]));
      expect(toolText(byId.get(1) as RpcResponse)).toContain(
        `Wrote ${path.join(nested, 'doc.html')}`,
      );
      expect(toolText(byId.get(2) as RpcResponse)).toContain(
        `Wrote ${path.join(dir, 'remote.html')}`,
      );
      expect(readFileSync(path.join(nested, 'doc.html'), 'utf8')).toContain('Nested body.');
      expect(readFileSync(path.join(dir, 'remote.html'), 'utf8')).toContain('Remote body.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs the tools and reports tool-level errors', async () => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'anytox-mcp-unit-')));
    try {
      writeFileSync(path.join(dir, 'doc.md'), '# Unit Doc\n\n## Intro\n\nUnit body.\n');
      const saved: Doc = {
        v: 1,
        title: 'Saved JSON',
        theme: 'studio',
        view: 'page',
        sections: [{ id: 's1', heading: 'Intro', blocks: [{ t: 'p', text: 'Saved body.' }] }],
      };
      writeFileSync(path.join(dir, 'saved.json'), JSON.stringify(saved));
      writeFileSync(path.join(dir, 'broken.json'), '{broken');
      writeFileSync(path.join(dir, 'invalid.json'), JSON.stringify({ v: 2, title: '', sections: [] }));

      const responses = await runSession(
        [
          { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'convert', arguments: { input: 'doc.md' } } },
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: {
              name: 'convert',
              arguments: { text: 'a,b\n1,2\n3,4\n5,6', format: 'csv', output: 'deck.html', theme: 'ink', view: 'deck', title: 'Data' },
            },
          },
          {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: { name: 'convert', arguments: { input: 'notes.txt', text: 'Notes\n\nPlain body.', format: 'text', output: 'notes.html' } },
          },
          {
            jsonrpc: '2.0',
            id: 4,
            method: 'tools/call',
            params: { name: 'convert', arguments: { input: 'raw.md', text: '# Raw\n\nBody.', output: 'raw.html' } },
          },
          {
            jsonrpc: '2.0',
            id: 5,
            method: 'tools/call',
            params: {
              name: 'convert',
              arguments: {
                input: 'https://example.test/remote.md',
                text: '# Remote\n\nBody.',
                output: 'remote.html',
              },
            },
          },
          {
            jsonrpc: '2.0',
            id: 6,
            method: 'tools/call',
            params: {
              name: 'convert',
              arguments: {
                input: 'page.html',
                text: '<!doctype html><html><body><h1>Page</h1><p>Page body.</p></body></html>',
                format: 'html',
                output: 'page-out.html',
              },
            },
          },
          {
            jsonrpc: '2.0',
            id: 7,
            method: 'tools/call',
            params: { name: 'convert', arguments: { input: 'doc.md', format: 'nope' } },
          },
          {
            jsonrpc: '2.0',
            id: 8,
            method: 'tools/call',
            params: { name: 'convert', arguments: { input: 'doc.md', theme: 'nope' } },
          },
          {
            jsonrpc: '2.0',
            id: 9,
            method: 'tools/call',
            params: { name: 'convert', arguments: { input: 'doc.md', view: 'nope' } },
          },
          {
            jsonrpc: '2.0',
            id: 10,
            method: 'tools/call',
            params: { name: 'convert', arguments: { input: 42 } },
          },
          {
            jsonrpc: '2.0',
            id: 11,
            method: 'tools/call',
            params: { name: 'convert', arguments: { input: '-' } },
          },
          {
            jsonrpc: '2.0',
            id: 12,
            method: 'tools/call',
            params: { name: 'to_markdown', arguments: { file: 'doc.html' } },
          },
          {
            jsonrpc: '2.0',
            id: 13,
            method: 'tools/call',
            params: { name: 'get_doc', arguments: { file: 'doc.html' } },
          },
          {
            jsonrpc: '2.0',
            id: 14,
            method: 'tools/call',
            params: { name: 'get_doc', arguments: { file: 'saved.json' } },
          },
          {
            jsonrpc: '2.0',
            id: 15,
            method: 'tools/call',
            params: { name: 'to_markdown', arguments: { file: 'saved.json' } },
          },
          {
            jsonrpc: '2.0',
            id: 16,
            method: 'tools/call',
            params: {
              name: 'update_doc',
              arguments: {
                file: 'saved.json',
                doc: { v: 1, title: 'Edited JSON', sections: [{ id: 's1', blocks: [{ t: 'p', text: 'New.' }] }] },
              },
            },
          },
          {
            jsonrpc: '2.0',
            id: 17,
            method: 'tools/call',
            params: { name: 'update_doc', arguments: { file: 'saved.json', doc: { v: 2, title: '', sections: [] } } },
          },
          {
            jsonrpc: '2.0',
            id: 18,
            method: 'tools/call',
            params: { name: 'update_doc', arguments: { file: 'saved.json', doc: [] } },
          },
          {
            jsonrpc: '2.0',
            id: 19,
            method: 'tools/call',
            params: {
              name: 'update_doc',
              arguments: {
                file: 'doc.html',
                doc: { v: 1, title: 'Edited HTML', sections: [{ id: 's1', blocks: [{ t: 'p', text: 'New.' }] }] },
              },
            },
          },
          {
            jsonrpc: '2.0',
            id: 20,
            method: 'tools/call',
            params: { name: 'to_markdown', arguments: { file: 'broken.json' } },
          },
          {
            jsonrpc: '2.0',
            id: 21,
            method: 'tools/call',
            params: { name: 'get_doc', arguments: { file: 'invalid.json' } },
          },
          {
            jsonrpc: '2.0',
            id: 22,
            method: 'tools/call',
            params: { name: 'get_doc', arguments: { file: 'missing.html' } },
          },
          {
            jsonrpc: '2.0',
            id: 23,
            method: 'tools/call',
            params: { name: 'get_doc', arguments: { file: '' } },
          },
          { jsonrpc: '2.0', id: 24, method: 'tools/call', params: {} },
          { jsonrpc: '2.0', id: 25, method: 'tools/call', params: { name: 'convert', arguments: [] } },
          { jsonrpc: '2.0', id: 26, method: 'tools/call', params: { name: 'unknown', arguments: {} } },
        ],
        dir,
      );

      const byId = new Map(responses.map((response) => [response.id as number, response]));
      expect(toolResult(byId.get(1) as RpcResponse).isError).toBeUndefined();
      expect(toolResult(byId.get(2) as RpcResponse).isError).toBeUndefined();
      expect(toolResult(byId.get(3) as RpcResponse).isError).toBeUndefined();
      expect(toolResult(byId.get(4) as RpcResponse).isError).toBeUndefined();
      expect(toolResult(byId.get(5) as RpcResponse).isError).toBeUndefined();
      expect(toolResult(byId.get(6) as RpcResponse).isError).toBeUndefined();

      expect(toolResult(byId.get(7) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(8) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(9) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(10) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(11) as RpcResponse).isError).toBe(true);

      expect(toolText(byId.get(12) as RpcResponse)).toContain('Unit body.');
      expect((JSON.parse(toolText(byId.get(13) as RpcResponse)) as Doc).title).toBe('Unit Doc');
      expect((JSON.parse(toolText(byId.get(14) as RpcResponse)) as Doc).title).toBe('Saved JSON');
      expect(toolText(byId.get(15) as RpcResponse)).toContain('Saved body.');

      expect(toolResult(byId.get(16) as RpcResponse).isError).toBeUndefined();
      expect(toolResult(byId.get(17) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(18) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(19) as RpcResponse).isError).toBeUndefined();

      const updated = JSON.parse(readFileSync(path.join(dir, 'saved.json'), 'utf8')) as Doc;
      expect(updated.theme).toBe('studio');
      expect(updated.view).toBe('page');
      expect(validate(updated)).toEqual([]);

      expect(toolResult(byId.get(20) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(21) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(22) as RpcResponse).isError).toBe(true);
      expect(toolResult(byId.get(23) as RpcResponse).isError).toBe(true);
      expect(byId.get(24)?.error?.code).toBe(-32602);
      expect(byId.get(25)?.error?.code).toBe(-32602);
      expect(toolResult(byId.get(26) as RpcResponse).isError).toBe(true);

      const updatedHtml = extractDoc(readFileSync(path.join(dir, 'doc.html'), 'utf8'));
      expect(updatedHtml.title).toBe('Edited HTML');
      expect(updatedHtml.theme).toBe('paper');
      expect(updatedHtml.view).toBe('page');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects invalid arguments for every tool and handles protocol defaults', async () => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'anytox-mcp-args-')));
    try {
      const saved: Doc = {
        v: 1,
        title: 'Saved',
        sections: [{ id: 's1', blocks: [{ t: 'p', text: 'Saved body.' }] }],
      };
      writeFileSync(path.join(dir, 'saved.json'), JSON.stringify(saved));
      writeFileSync(path.join(dir, 'null.json'), 'null');

      const responses = await runSession(
        [
          '',
          { jsonrpc: '2.0', id: 1, method: 'initialize', params: null },
          { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } },
          { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'convert' } },
          { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'convert', arguments: { input: 5 } } },
          {
            jsonrpc: '2.0',
            id: 5,
            method: 'tools/call',
            params: { name: 'convert', arguments: { text: '# Raw\n\nBody.', title: '' } },
          },
          {
            jsonrpc: '2.0',
            id: 6,
            method: 'tools/call',
            params: {
              name: 'convert',
              arguments: { text: '# Remote\n\nRemote body.', input: 'https://example.test/remote.md' },
            },
          },
          { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'to_markdown' } },
          { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'to_markdown', arguments: { file: 3 } } },
          { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'to_markdown', arguments: { file: '' } } },
          { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'get_doc' } },
          { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'get_doc', arguments: { file: 3 } } },
          { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'get_doc', arguments: { file: 'null.json' } } },
          { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'update_doc' } },
          { jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'update_doc', arguments: { file: 'saved.json' } } },
          {
            jsonrpc: '2.0',
            id: 15,
            method: 'tools/call',
            params: { name: 'update_doc', arguments: { file: 'saved.json', doc: null } },
          },
          {
            jsonrpc: '2.0',
            id: 16,
            method: 'tools/call',
            params: {
              name: 'update_doc',
              arguments: {
                file: 'saved.json',
                doc: {
                  v: 1,
                  title: 'Styled',
                  theme: 'ink',
                  view: 'deck',
                  sections: [{ id: 's1', blocks: [{ t: 'p', text: 'Styled body.' }] }],
                },
              },
            },
          },
        ],
        dir,
      );

      const byId = new Map(responses.map((response) => [response.id as number, response]));
      expect((byId.get(1)?.result as { protocolVersion: string }).protocolVersion).toBe('2025-06-18');
      expect((byId.get(2)?.result as { protocolVersion: string }).protocolVersion).toBe('2025-06-18');

      expect(toolText(byId.get(3) as RpcResponse)).toContain('Provide input or text');
      expect(toolText(byId.get(4) as RpcResponse)).toContain('input must be a string');
      expect(toolText(byId.get(5) as RpcResponse)).toContain('/title');
      expect(toolResult(byId.get(6) as RpcResponse).isError).toBeUndefined();
      expect(readFileSync(path.join(dir, 'remote.html'), 'utf8')).toContain('Remote body.');

      expect(toolText(byId.get(7) as RpcResponse)).toContain('file is required');
      expect(toolText(byId.get(8) as RpcResponse)).toContain('file must be a string');
      expect(toolText(byId.get(9) as RpcResponse)).toContain('file is required');
      expect(toolText(byId.get(10) as RpcResponse)).toContain('file is required');
      expect(toolText(byId.get(11) as RpcResponse)).toContain('file must be a string');
      expect(toolText(byId.get(12) as RpcResponse)).toContain('/: Document must be an object');
      expect(toolText(byId.get(13) as RpcResponse)).toContain('file is required');
      expect(toolText(byId.get(14) as RpcResponse)).toContain('doc must be an object');
      expect(toolText(byId.get(15) as RpcResponse)).toContain('doc must be an object');

      expect(toolResult(byId.get(16) as RpcResponse).isError).toBeUndefined();
      const updated = JSON.parse(readFileSync(path.join(dir, 'saved.json'), 'utf8')) as Doc;
      expect(updated.theme).toBe('ink');
      expect(updated.view).toBe('deck');
      expect(validate(updated)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
