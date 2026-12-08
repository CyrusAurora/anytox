import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';

export interface FindBrowserOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  exists?: (file: string) => boolean;
}

interface CdpError {
  code?: number;
  message?: string;
}

interface CdpMessage {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: CdpError;
  sessionId?: string;
}

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

interface EventWaiter extends PendingCall {
  method: string;
  sessionId?: string;
}

export class CdpConnection {
  private readonly writable: Writable;
  private readonly readable: Readable;
  private buffer: Buffer = Buffer.alloc(0);
  private nextId = 1;
  private readonly pending = new Map<number, PendingCall>();
  private readonly waiters = new Set<EventWaiter>();
  private failure: Error | null = null;

  private readonly onData = (chunk: Buffer | string): void => {
    const incoming = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    this.buffer =
      this.buffer.length === 0 ? incoming : Buffer.concat([this.buffer, incoming]);

    for (;;) {
      const end = this.buffer.indexOf(0);
      if (end === -1) {
        break;
      }
      const frame = this.buffer.subarray(0, end).toString('utf8');
      this.buffer = this.buffer.subarray(end + 1);
      if (frame !== '') {
        this.dispatch(frame);
      }
    }
  };

  private readonly onError = (error: Error): void => {
    this.fail(error);
  };

  private readonly onEnd = (): void => {
    this.fail(new Error('Browser closed the DevTools pipe'));
  };

  constructor(writable: Writable, readable: Readable) {
    this.writable = writable;
    this.readable = readable;
    readable.on('data', this.onData);
    readable.on('error', this.onError);
    readable.on('end', this.onEnd);
    writable.on('error', this.onError);
  }

  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<T> {
    const id = this.nextId;
    this.nextId += 1;
    const message: CdpMessage = { id, method, params };
    if (sessionId !== undefined) {
      message.sessionId = sessionId;
    }

    return new Promise<T>((resolve, reject) => {
      if (this.failure !== null) {
        reject(this.failure);
        return;
      }
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      try {
        this.writable.write(`${JSON.stringify(message)}\0`);
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  waitForEvent<T = Record<string, unknown>>(method: string, sessionId?: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.failure !== null) {
        reject(this.failure);
        return;
      }
      this.waiters.add({
        method,
        sessionId,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
    });
  }

  dispose(): void {
    this.readable.removeListener('data', this.onData);
    this.readable.removeListener('error', this.onError);
    this.readable.removeListener('end', this.onEnd);
    this.fail(new Error('CDP connection closed'));
  }

  private dispatch(frame: string): void {
    let message: CdpMessage;
    try {
      message = JSON.parse(frame) as CdpMessage;
    } catch {
      this.fail(new Error('Browser sent an invalid DevTools message'));
      return;
    }

    if (typeof message.id === 'number') {
      const pending = this.pending.get(message.id);
      if (pending === undefined) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error !== undefined) {
        pending.reject(new Error(message.error.message ?? 'Browser command failed'));
      } else {
        pending.resolve(message.result ?? {});
      }
      return;
    }

    if (typeof message.method !== 'string') {
      return;
    }
    for (const waiter of Array.from(this.waiters)) {
      if (
        waiter.method === message.method &&
        (waiter.sessionId === undefined || waiter.sessionId === message.sessionId)
      ) {
        this.waiters.delete(waiter);
        waiter.resolve(message.params ?? {});
      }
    }
  }

  private fail(error: Error): void {
    if (this.failure === null) {
      this.failure = error;
    }
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    for (const waiter of this.waiters.values()) {
      waiter.reject(error);
    }
    this.pending.clear();
    this.waiters.clear();
  }
}

const MAC_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
];

const LINUX_COMMANDS = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  'microsoft-edge',
];

const WINDOWS_BROWSERS = [
  path.win32.join('Google', 'Chrome', 'Application', 'chrome.exe'),
  path.win32.join('Microsoft', 'Edge', 'Application', 'msedge.exe'),
];

const HEADLESS_FLAGS = [
  '--headless=new',
  '--remote-debugging-pipe',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
];

const RUNTIME_PRESENT_EXPRESSION = "document.getElementById('anytox-runtime') !== null";
const READY_EXPRESSION = "document.documentElement.dataset.anytoxReady === '1'";
const READY_POLL_MS = 100;
const READY_TIMEOUT_MS = 10_000;
const DEFAULT_TIMEOUT_MS = 60_000;
const CLOSE_TIMEOUT_MS = 2_000;

export interface ScreenshotClip {
  x: number;
  y: number;
  width: number;
  height: number;
  scale?: number;
}

export interface BrowserExportOptions {
  width?: number;
  height?: number;
  deviceScaleFactor?: number;
  clip?: ScreenshotClip;
  timeoutMs?: number;
}

interface EvaluateResponse {
  result?: { value?: unknown };
  exceptionDetails?: { text?: string };
}

function firstExisting(candidates: string[], exists: (file: string) => boolean): string | null {
  for (const candidate of candidates) {
    if (exists(candidate)) {
      return candidate;
    }
  }
  return null;
}

function findOnPath(
  command: string,
  pathValue: string,
  exists: (file: string) => boolean,
): string | null {
  for (const dir of pathValue.split(':')) {
    if (dir === '') {
      continue;
    }
    const candidate = path.posix.join(dir, command);
    if (exists(candidate)) {
      return candidate;
    }
  }
  return null;
}

function windowsCandidates(env: NodeJS.ProcessEnv): string[] {
  const roots = [
    env.ProgramFiles ?? 'C:\\Program Files',
    env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
    env.LOCALAPPDATA ?? '',
  ];
  const candidates: string[] = [];
  for (const root of roots) {
    if (root === '') {
      continue;
    }
    for (const browser of WINDOWS_BROWSERS) {
      candidates.push(path.win32.join(root, browser));
    }
  }
  return candidates;
}

export function findBrowser(options: FindBrowserOptions = {}): string | null {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const exists = options.exists ?? existsSync;

  const override = env.ANYTOX_BROWSER?.trim();
  if (override !== undefined && override !== '') {
    return override;
  }

  if (platform === 'darwin') {
    return firstExisting(MAC_PATHS, exists);
  }

  if (platform === 'win32') {
    return firstExisting(windowsCandidates(env), exists);
  }

  const pathValue = env.PATH ?? env.Path ?? '';
  for (const command of LINUX_COMMANDS) {
    const found = findOnPath(command, pathValue, exists);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

function browserArgs(profileDir: string, noSandbox = false): string[] {
  const args = [...HEADLESS_FLAGS, `--user-data-dir=${profileDir}`];
  if (noSandbox || (process.platform === 'linux' && process.getuid?.() === 0)) {
    args.push('--no-sandbox');
  }
  return args;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (hasExited(child)) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout;
    const onExit = (): void => {
      clearTimeout(timer);
      child.removeListener('exit', onExit);
      child.removeListener('close', onExit);
      resolve(true);
    };
    timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      child.removeListener('close', onExit);
      resolve(hasExited(child));
    }, timeoutMs);
    child.once('exit', onExit);
    child.once('close', onExit);
  });
}

function killChild(child: ChildProcess): void {
  try {
    child.kill('SIGKILL');
  } catch {
    return;
  }
}

async function closeBrowser(
  connection: CdpConnection,
  child: ChildProcess,
): Promise<void> {
  try {
    void connection.send('Browser.close').catch(() => undefined);
  } catch {
    // The pipe may already be closed.
  }

  if (!(await waitForExit(child, CLOSE_TIMEOUT_MS))) {
    killChild(child);
    await waitForExit(child, CLOSE_TIMEOUT_MS);
  }
  connection.dispose();
}

async function waitForReady(
  connection: CdpConnection,
  sessionId: string,
): Promise<void> {
  const present = await connection.send<EvaluateResponse>(
    'Runtime.evaluate',
    { expression: RUNTIME_PRESENT_EXPRESSION, returnByValue: true },
    sessionId,
  );
  if (present.exceptionDetails !== undefined) {
    throw new Error(present.exceptionDetails.text ?? 'Page readiness check failed');
  }
  if (present.result?.value !== true) {
    return;
  }

  const deadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    const response = await connection.send<EvaluateResponse>(
      'Runtime.evaluate',
      { expression: READY_EXPRESSION, returnByValue: true },
      sessionId,
    );
    if (response.exceptionDetails !== undefined) {
      throw new Error(response.exceptionDetails.text ?? 'Page readiness check failed');
    }
    if (response.result?.value === true) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new Error('Page did not become ready within 10 s');
    }
    await delay(READY_POLL_MS);
  }
}

interface RunOptions {
  width: number;
  height: number;
  deviceScaleFactor: number;
  timeoutMs: number;
  noSandbox?: boolean;
}

class BrowserLaunchError extends Error {
  readonly sandbox: boolean;

  constructor(message: string, stderr: string) {
    const detail = stderr.trim().split('\n').slice(-3).join('\n');
    super(detail === '' ? message : `${message}\n${detail}`);
    this.sandbox = /sandbox/i.test(stderr);
  }
}

async function runCdp<T>(
  browser: string,
  options: RunOptions,
  task: (connection: CdpConnection, sessionId: string) => Promise<T>,
): Promise<T> {
  const profileDir = await mkdtemp(path.join(os.tmpdir(), 'anytox-browser-'));
  let child: ChildProcess | undefined;
  let connection: CdpConnection | undefined;
  let timer: NodeJS.Timeout | undefined;
  let stderr = '';

  try {
    child = spawn(browser, browserArgs(profileDir, options.noSandbox), {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.stderr?.on('error', () => undefined);

    const writePipe = child.stdio[3] as Writable | null;
    const readPipe = child.stdio[4] as Readable | null;
    if (writePipe === null || readPipe === null) {
      throw new Error('Browser did not expose the DevTools pipe');
    }
    writePipe.on('error', () => undefined);
    readPipe.on('error', () => undefined);
    const conn = new CdpConnection(writePipe, readPipe);
    connection = conn;

    const failed = new Promise<never>((_, reject) => {
      child?.once('error', reject);
      child?.once('close', (code, signal) => {
        const detail = stderr.trim();
        if (detail !== '') {
          reject(new Error(detail));
          return;
        }
        const reason = signal === null ? `code ${String(code)}` : `signal ${signal}`;
        reject(new Error(`Browser exited unexpectedly (${reason})`));
      });
    });

    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Browser export timed out after ${options.timeoutMs} ms`));
      }, options.timeoutMs);
    });

    const page = async (): Promise<T> => {
      const target = await conn.send<{ targetId: string }>('Target.createTarget', {
        url: 'about:blank',
      });
      const attached = await conn.send<{ sessionId: string }>('Target.attachToTarget', {
        targetId: target.targetId,
        flatten: true,
      });
      const sessionId = attached.sessionId;
      await conn.send(
        'Emulation.setDeviceMetricsOverride',
        {
          width: options.width,
          height: options.height,
          deviceScaleFactor: options.deviceScaleFactor,
          mobile: false,
        },
        sessionId,
      );
      await conn.send('Page.enable', {}, sessionId);
      return task(conn, sessionId);
    };

    return await Promise.race([page(), failed, timedOut]);
  } catch (error) {
    if (child !== undefined) {
      await waitForExit(child, 1000);
    }
    if (child === undefined || !hasExited(child) || stderr.trim() === '') {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new BrowserLaunchError(message, stderr);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (child !== undefined) {
      if (connection !== undefined) {
        await closeBrowser(connection, child);
      } else {
        killChild(child);
      }
    }
    await rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function exportPage(
  browser: string,
  url: string,
  options: BrowserExportOptions,
  capture: (connection: CdpConnection, sessionId: string) => Promise<string>,
): Promise<Buffer> {
  const width = options.width ?? 1280;
  const height = options.height ?? 720;
  const run = (noSandbox: boolean): Promise<string> =>
    runCdp(
      browser,
      {
        width,
        height,
        deviceScaleFactor: options.deviceScaleFactor ?? 1,
        timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        noSandbox,
      },
      async (connection, sessionId) => {
        const loaded = connection.waitForEvent('Page.loadEventFired', sessionId);
        await connection.send('Page.navigate', { url }, sessionId);
        await loaded;
        await waitForReady(connection, sessionId);
        return capture(connection, sessionId);
      },
    );
  let data: string;
  try {
    data = await run(false);
  } catch (error) {
    // Some Linux setups (e.g. AppArmor-restricted user namespaces) cannot start
    // the browser sandbox; the page is the user's own local file, so retry once without it.
    if (!(error instanceof BrowserLaunchError) || !error.sandbox) {
      throw error;
    }
    data = await run(true);
  }
  return Buffer.from(data, 'base64');
}

export async function exportPdf(
  browser: string,
  url: string,
  output: string,
  options: BrowserExportOptions = {},
): Promise<void> {
  const bytes = await exportPage(browser, url, options, async (connection, sessionId) => {
    const result = await connection.send<{ data: string }>(
      'Page.printToPDF',
      { printBackground: true, preferCSSPageSize: true },
      sessionId,
    );
    return result.data;
  });
  await writeFile(output, bytes);
}

export async function exportPng(
  browser: string,
  url: string,
  output: string,
  options: BrowserExportOptions = {},
): Promise<void> {
  const bytes = await exportPage(browser, url, options, async (connection, sessionId) => {
    const params: Record<string, unknown> = { format: 'png' };
    if (options.clip !== undefined) {
      params.clip = options.clip;
    }
    const result = await connection.send<{ data: string }>(
      'Page.captureScreenshot',
      params,
      sessionId,
    );
    return result.data;
  });
  await writeFile(output, bytes);
}
