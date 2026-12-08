import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import { CdpConnection, exportPdf, exportPng, findBrowser } from '../src/browser.js';

function existsIn(files: string[]): (file: string) => boolean {
  const set = new Set(files);
  return (file) => set.has(file);
}

describe('findBrowser', () => {
  it('uses ANYTOX_BROWSER before platform paths', () => {
    const browser = findBrowser({
      env: { ANYTOX_BROWSER: '/custom/chrome' },
      platform: 'darwin',
      exists: () => true,
    });
    expect(browser).toBe('/custom/chrome');
  });

  it('ignores an empty ANYTOX_BROWSER', () => {
    const browser = findBrowser({
      env: { ANYTOX_BROWSER: '  ' },
      platform: 'linux',
      exists: () => false,
    });
    expect(browser).toBeNull();
  });

  it('checks the common macOS application bundles in order', () => {
    const edge = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
    const chromium = '/Applications/Chromium.app/Contents/MacOS/Chromium';
    const browser = findBrowser({
      env: {},
      platform: 'darwin',
      exists: existsIn([edge, chromium]),
    });
    expect(browser).toBe(chromium);
  });

  it('falls back to the Brave bundle on macOS', () => {
    const brave = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
    const browser = findBrowser({
      env: {},
      platform: 'darwin',
      exists: existsIn([brave]),
    });
    expect(browser).toBe(brave);
  });

  it('returns null when no macOS bundle exists', () => {
    expect(
      findBrowser({
        env: {},
        platform: 'darwin',
        exists: () => false,
      }),
    ).toBeNull();
  });

  it('looks up Linux browser commands on PATH', () => {
    const expected = '/opt/bin/chromium';
    const browser = findBrowser({
      env: { PATH: '/usr/bin:/opt/bin' },
      platform: 'linux',
      exists: existsIn([expected]),
    });
    expect(browser).toBe(expected);
  });

  it('accepts Path, empty PATH entries, and the microsoft-edge command', () => {
    const expected = '/opt/bin/microsoft-edge';
    const browser = findBrowser({
      env: { Path: ':/opt/bin:' },
      platform: 'linux',
      exists: existsIn([expected]),
    });
    expect(browser).toBe(expected);
  });

  it('prefers google-chrome over later Linux commands', () => {
    const browser = findBrowser({
      env: { PATH: '/bin' },
      platform: 'linux',
      exists: (file) => file === '/bin/google-chrome' || file === '/bin/chromium',
    });
    expect(browser).toBe('/bin/google-chrome');
  });

  it('finds Chrome and Edge under the Windows program directories', () => {
    const chrome = path.win32.join(
      'C:\\Program Files',
      'Google',
      'Chrome',
      'Application',
      'chrome.exe',
    );
    const edge = path.win32.join(
      'C:\\Program Files (x86)',
      'Microsoft',
      'Edge',
      'Application',
      'msedge.exe',
    );

    expect(
      findBrowser({
        env: { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' },
        platform: 'win32',
        exists: existsIn([chrome]),
      }),
    ).toBe(chrome);

    expect(
      findBrowser({
        env: { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' },
        platform: 'win32',
        exists: existsIn([edge]),
      }),
    ).toBe(edge);
  });

  it('finds a Windows browser under LOCALAPPDATA', () => {
    const chrome = path.win32.join(
      'C:\\Users\\me\\AppData\\Local',
      'Google',
      'Chrome',
      'Application',
      'chrome.exe',
    );
    const browser = findBrowser({
      env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
      platform: 'win32',
      exists: existsIn([chrome]),
    });
    expect(browser).toBe(chrome);
  });

  it('returns null when no browser exists', () => {
    expect(
      findBrowser({
        env: { PATH: '/usr/bin' },
        platform: 'linux',
        exists: () => false,
      }),
    ).toBeNull();
  });
});

describe('CdpConnection', () => {
  function connect(): {
    connection: CdpConnection;
    toBrowser: PassThrough;
    fromBrowser: PassThrough;
  } {
    const toBrowser = new PassThrough();
    const fromBrowser = new PassThrough();
    return {
      connection: new CdpConnection(toBrowser, fromBrowser),
      toBrowser,
      fromBrowser,
    };
  }

  function requests(stream: PassThrough): Array<Record<string, unknown>> {
    const value: string = stream.read()?.toString('utf8') ?? '';
    return value
      .split('\0')
      .filter((frame) => frame !== '')
      .map((frame) => JSON.parse(frame) as Record<string, unknown>);
  }

  it('writes NUL-terminated requests with increasing ids and optional sessions', () => {
    const { connection, toBrowser } = connect();

    const first = connection.send('Page.enable');
    const second = connection.send('Runtime.evaluate', { expression: 'true' }, 'session-1');
    void first.catch(() => undefined);
    void second.catch(() => undefined);

    expect(requests(toBrowser)).toEqual([
      { id: 1, method: 'Page.enable', params: {} },
      {
        id: 2,
        method: 'Runtime.evaluate',
        params: { expression: 'true' },
        sessionId: 'session-1',
      },
    ]);
    connection.dispose();
  });

  it('matches responses by id across partial and combined frames', async () => {
    const { connection, fromBrowser } = connect();

    const first = connection.send<{ value: string }>('First');
    const second = connection.send<{ value: string }>('Second');

    fromBrowser.write('{"id":2,"result":{"value":"two"}}\0{"id":1,');
    fromBrowser.write('"result":{"value":"one"}}\0');

    await expect(second).resolves.toEqual({ value: 'two' });
    await expect(first).resolves.toEqual({ value: 'one' });
    connection.dispose();
  });

  it('rejects a request when the browser returns an error', async () => {
    const { connection, fromBrowser } = connect();

    const call = connection.send('Missing');
    fromBrowser.write(`${JSON.stringify({ id: 1, error: { message: 'no such method' } })}\0`);

    await expect(call).rejects.toThrow('no such method');
    connection.dispose();
  });

  it('resolves event waiters only for the requested session', async () => {
    const { connection, fromBrowser } = connect();

    const event = connection.waitForEvent('Page.loadEventFired', 'session-1');
    fromBrowser.write(
      `${JSON.stringify({ method: 'Page.loadEventFired', params: { wrong: true }, sessionId: 'other' })}\0`,
    );
    fromBrowser.write(
      `${JSON.stringify({ method: 'Page.loadEventFired', params: { right: true }, sessionId: 'session-1' })}\0`,
    );

    await expect(event).resolves.toEqual({ right: true });
    connection.dispose();
  });

  it('rejects pending calls after the connection closes', async () => {
    const { connection } = connect();

    const call = connection.send('Pending');
    connection.dispose();

    await expect(call).rejects.toThrow(/closed/i);
  });

  it('rejects waiters registered after the connection fails', async () => {
    const { connection } = connect();
    connection.dispose();

    await expect(connection.waitForEvent('Page.loadEventFired')).rejects.toThrow(/closed/i);
  });

  it('ignores unknown ids, missing results, and frames without a method', async () => {
    const { connection, fromBrowser } = connect();
    const first = connection.send<{ value: string }>('First');

    fromBrowser.write(`${JSON.stringify({ id: 99, result: { value: 'stale' } })}\0`);
    fromBrowser.write(`${JSON.stringify({ some: 'notification' })}\0`);
    fromBrowser.write(`${JSON.stringify({ id: 1, error: {} })}\0`);

    await expect(first).rejects.toThrow('Browser command failed');

    const second = connection.send<Record<string, unknown>>('Second');
    fromBrowser.write(`${JSON.stringify({ id: 2 })}\0`);
    await expect(second).resolves.toEqual({});

    const event = connection.waitForEvent<Record<string, unknown>>('Custom.event');
    fromBrowser.write(`${JSON.stringify({ method: 'Custom.event' })}\0`);
    await expect(event).resolves.toEqual({});
    connection.dispose();
  });

  it('handles buffer chunks, empty frames, and malformed JSON', async () => {
    const { connection, fromBrowser } = connect();
    const call = connection.send('Pending');
    call.catch(() => undefined);

    fromBrowser.write(Buffer.from('\0not json\0', 'utf8'));

    await expect(call).rejects.toThrow(/invalid DevTools message/i);
  });

  it('rejects writes that throw strings and Error instances', async () => {
    let writes = 0;
    const writable = {
      on: () => writable,
      write: () => {
        writes += 1;
        if (writes === 1) {
          throw 'pipe closed';
        }
        throw new Error('pipe failed');
      },
    } as unknown as Writable;
    const connection = new CdpConnection(writable, new PassThrough());

    await expect(connection.send('First')).rejects.toThrow('pipe closed');
    await expect(connection.send('Second')).rejects.toThrow('pipe failed');
  });
});

const scriptDir = mkdtempSync(path.join(tmpdir(), 'anytox-fake-cdp-'));

afterAll(() => {
  rmSync(scriptDir, { recursive: true, force: true });
});

function writeFakeBrowser(name: string, source: string): string {
  const file = path.join(scriptDir, name);
  writeFileSync(file, source, { mode: 0o755 });
  return file;
}

function fakeCdpBrowser(): string {
  return writeFakeBrowser(
    'fake-browser.cjs',
    `#!/usr/bin/env node
const fs = require('node:fs');
const pdf = Buffer.from('%PDF-1.4\\n').toString('base64');
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64');
let buffer = Buffer.alloc(0);
function send(message) {
  fs.writeSync(4, JSON.stringify(message) + '\\0');
}
function handle(request) {
  const id = request.id;
  switch (request.method) {
    case 'Target.createTarget':
      send({ id, result: { targetId: 'target-1' } });
      break;
    case 'Target.attachToTarget':
      send({ id, result: { sessionId: 'session-1' } });
      break;
    case 'Emulation.setDeviceMetricsOverride':
    case 'Page.enable':
      send({ id, result: {} });
      break;
    case 'Page.navigate':
      send({ id, result: { frameId: 'frame-1' } });
      send({ method: 'Page.loadEventFired', params: { timestamp: 1 }, sessionId: request.sessionId });
      break;
    case 'Runtime.evaluate':
      send({ id, result: { result: { type: 'boolean', value: true } } });
      break;
    case 'Page.printToPDF':
      send({ id, result: { data: pdf } });
      break;
    case 'Page.captureScreenshot':
      send({ id, result: { data: png } });
      break;
    case 'Browser.close':
      send({ id, result: {} });
      process.exit(0);
      break;
    default:
      send({ id, error: { message: 'unknown method ' + request.method } });
  }
}
fs.createReadStream(null, { fd: 3 }).on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  let index;
  while ((index = buffer.indexOf(0)) !== -1) {
    const frame = buffer.subarray(0, index).toString('utf8');
    buffer = buffer.subarray(index + 1);
    if (frame !== '') {
      handle(JSON.parse(frame));
    }
  }
});
`,
  );
}

function silentCdpBrowser(): string {
  return writeFakeBrowser(
    'silent-browser.cjs',
    `#!/usr/bin/env node
const fs = require('node:fs');
let buffer = Buffer.alloc(0);
function send(message) {
  fs.writeSync(4, JSON.stringify(message) + '\\0');
}
fs.createReadStream(null, { fd: 3 }).on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  let index;
  while ((index = buffer.indexOf(0)) !== -1) {
    const frame = buffer.subarray(0, index).toString('utf8');
    buffer = buffer.subarray(index + 1);
    if (frame === '') {
      continue;
    }
    const request = JSON.parse(frame);
    if (request.method === 'Browser.close') {
      send({ id: request.id, result: {} });
      process.exit(0);
    }
  }
});
`,
  );
}

interface EvaluateConfig {
  present: boolean | 'throw';
  presentText?: string;
  ready?: boolean[] | 'throw';
  readyText?: string;
}

function cdpServerSource(config: EvaluateConfig): string {
  return `
const fs = require('node:fs');
const config = ${JSON.stringify(config)};
const pdf = Buffer.from('%PDF-1.4\\n').toString('base64');
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64');
let buffer = Buffer.alloc(0);
let readyIndex = 0;
function send(message) {
  fs.writeSync(4, JSON.stringify(message) + '\\0');
}
function evaluate(request) {
  const expression = (request.params && request.params.expression) || '';
  if (expression.includes('anytox-runtime')) {
    if (config.present === 'throw') {
      const details = config.presentText === undefined ? {} : { text: config.presentText };
      send({ id: request.id, result: { exceptionDetails: details } });
      return;
    }
    send({ id: request.id, result: { result: { type: 'boolean', value: config.present } } });
    return;
  }
  if (config.ready === 'throw') {
    const details = config.readyText === undefined ? {} : { text: config.readyText };
    send({ id: request.id, result: { exceptionDetails: details } });
    return;
  }
  const values = Array.isArray(config.ready) ? config.ready : [true];
  const value = values[Math.min(readyIndex, values.length - 1)];
  readyIndex += 1;
  send({ id: request.id, result: { result: { type: 'boolean', value } } });
}
function handle(request) {
  const id = request.id;
  switch (request.method) {
    case 'Target.createTarget':
      send({ id, result: { targetId: 'target-1' } });
      break;
    case 'Target.attachToTarget':
      send({ id, result: { sessionId: 'session-1' } });
      break;
    case 'Emulation.setDeviceMetricsOverride':
    case 'Page.enable':
      send({ id, result: {} });
      break;
    case 'Page.navigate':
      send({ id, result: { frameId: 'frame-1' } });
      send({ method: 'Page.loadEventFired', params: { timestamp: 1 }, sessionId: request.sessionId });
      break;
    case 'Runtime.evaluate':
      evaluate(request);
      break;
    case 'Page.printToPDF':
      send({ id, result: { data: pdf } });
      break;
    case 'Page.captureScreenshot':
      send({ id, result: { data: png } });
      break;
    case 'Browser.close':
      send({ id, result: {} });
      process.exit(0);
      break;
    default:
      send({ id, error: { message: 'unknown method ' + request.method } });
  }
}
fs.createReadStream(null, { fd: 3 }).on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  let index;
  while ((index = buffer.indexOf(0)) !== -1) {
    const frame = buffer.subarray(0, index).toString('utf8');
    buffer = buffer.subarray(index + 1);
    if (frame !== '') {
      handle(JSON.parse(frame));
    }
  }
});
`;
}

function fakeEvaluateBrowser(name: string, config: EvaluateConfig): string {
  return writeFakeBrowser(name, `#!/usr/bin/env node${cdpServerSource(config)}`);
}

function sandboxRetryBrowser(): string {
  const state = path.join(scriptDir, 'sandbox-attempts.json');
  return writeFakeBrowser(
    'sandbox-retry-browser.cjs',
    `#!/usr/bin/env node
const nodeFs = require('node:fs');
const state = ${JSON.stringify(state)};
const attempts = nodeFs.existsSync(state) ? JSON.parse(nodeFs.readFileSync(state, 'utf8')) : [];
attempts.push(process.argv.slice(2));
nodeFs.writeFileSync(state, JSON.stringify(attempts));
if (attempts.length === 1) {
  process.stderr.write('No usable sandbox! Update your kernel or run with --no-sandbox.\\n');
  process.exit(1);
}
${cdpServerSource({ present: true, ready: [true] })}`,
  );
}

describe.skipIf(process.platform === 'win32')('browser CDP export', () => {
  it('retries without the sandbox after a sandbox startup failure', async () => {
    const state = path.join(scriptDir, 'sandbox-attempts.json');
    rmSync(state, { force: true });
    const browser = sandboxRetryBrowser();
    const pdf = path.join(scriptDir, 'retry.pdf');

    await exportPdf(browser, 'file:///tmp/page.html', pdf, { timeoutMs: 5_000 });

    expect(readFileSync(pdf).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const attempts = JSON.parse(readFileSync(state, 'utf8')) as string[][];
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toContain('--no-sandbox');
    if (typeof process.getuid === 'function' && process.getuid() !== 0) {
      expect(attempts[0]).not.toContain('--no-sandbox');
    }
  });

  it('skips readiness polling for a page without the AnyToX runtime', async () => {
    const browser = fakeEvaluateBrowser('no-runtime-browser.cjs', { present: false });
    const pdf = path.join(scriptDir, 'plain-page.pdf');

    await exportPdf(browser, 'file:///tmp/plain.html', pdf, { timeoutMs: 5_000 });

    expect(readFileSync(pdf).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('waits for the AnyToX runtime to report readiness', async () => {
    const browser = fakeEvaluateBrowser('poll-runtime-browser.cjs', {
      present: true,
      ready: [false, false, true],
    });
    const pdf = path.join(scriptDir, 'ready.pdf');

    await exportPdf(browser, 'file:///tmp/page.html', pdf, { timeoutMs: 5_000 });

    expect(readFileSync(pdf).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('reports evaluation errors and missing error text during readiness checks', async () => {
    const withText = fakeEvaluateBrowser('present-error-browser.cjs', {
      present: 'throw',
      presentText: 'present check exploded',
    });
    await expect(
      exportPdf(withText, 'file:///tmp/page.html', path.join(scriptDir, 'present.pdf'), {
        timeoutMs: 5_000,
      }),
    ).rejects.toThrow('present check exploded');

    const withoutText = fakeEvaluateBrowser('present-error-plain-browser.cjs', {
      present: 'throw',
    });
    await expect(
      exportPdf(withoutText, 'file:///tmp/page.html', path.join(scriptDir, 'present-plain.pdf'), {
        timeoutMs: 5_000,
      }),
    ).rejects.toThrow('Page readiness check failed');
  });

  it('reports ready-check exceptions', async () => {
    const browser = fakeEvaluateBrowser('ready-error-browser.cjs', {
      present: true,
      ready: 'throw',
      readyText: 'ready check exploded',
    });

    await expect(
      exportPdf(browser, 'file:///tmp/page.html', path.join(scriptDir, 'ready-error.pdf'), {
        timeoutMs: 5_000,
      }),
    ).rejects.toThrow('ready check exploded');
  });

  it('prints PDFs and captures PNGs through the DevTools pipe', async () => {
    const browser = fakeCdpBrowser();
    const pdf = path.join(scriptDir, 'out.pdf');
    const png = path.join(scriptDir, 'out.png');

    await exportPdf(browser, 'file:///tmp/page.html', pdf, { timeoutMs: 5_000 });
    await exportPng(browser, 'file:///tmp/page.html', png, {
      width: 320,
      height: 180,
      clip: { x: 0, y: 0, width: 1280, height: 720, scale: 0.25 },
      timeoutMs: 5_000,
    });

    expect(readFileSync(pdf).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect([...readFileSync(png).subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it('rejects with a clear message when the browser does not answer', async () => {
    const output = path.join(scriptDir, 'timeout.pdf');

    await expect(
      exportPdf(silentCdpBrowser(), 'file:///tmp/page.html', output, { timeoutMs: 100 }),
    ).rejects.toThrow(/timed out after 100 ms/i);
  });

  it('reports a browser that cannot be started', async () => {
    const output = path.join(scriptDir, 'missing.pdf');

    await expect(
      exportPdf(path.join(scriptDir, 'missing-browser'), 'about:blank', output, {
        timeoutMs: 5_000,
      }),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
