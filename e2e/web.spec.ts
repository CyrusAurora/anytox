import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { makePdf } from '../test/helpers/make-pdf';
import { expect, test } from './base';

const siteDir = path.resolve('site');

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
};

let server: Server;
let origin = '';

function contentType(file: string): string {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

async function gotoApp(page: Page): Promise<void> {
  await page.goto(`${origin}/`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
}

test.beforeAll(async () => {
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(siteDir, relative);
    if (file !== siteDir && !file.startsWith(siteDir + path.sep)) {
      response.statusCode = 403;
      response.end('Forbidden');
      return;
    }
    try {
      const data = await readFile(file);
      response.setHeader('content-type', contentType(file));
      response.end(data);
    } catch {
      response.statusCode = 404;
      response.end('Not found');
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Static server did not get an address');
  }
  origin = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test('loads with no console errors and no requests outside the origin', async ({ page }) => {
  const consoleErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    consoleErrors.push(error.message);
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin !== origin
    ) {
      externalRequests.push(request.url());
    }
  });

  await gotoApp(page);
  await expect(page.locator('.wordmark')).toHaveText('AnyToX');
  await page.waitForTimeout(300);

  expect(consoleErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('Chinese sample renders its title in the preview', async ({ page }) => {
  await gotoApp(page);
  await page.locator('[data-sample="zh"]').click();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('一座城市的骑行一年');
});

test('preview runtime runs inside the sandbox', async ({ page }) => {
  await gotoApp(page);
  await page.locator('[data-sample="zh"]').click();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('一座城市的骑行一年');
  await expect(frame.locator('.ax-toolbar')).toHaveCount(1);
});

test('switching to the Ink theme updates the preview document', async ({ page }) => {
  await gotoApp(page);
  await page.locator('[data-sample="zh"]').click();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('一座城市的骑行一年');

  await page.locator('[data-theme-choice="ink"]').click();
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'ink');
});

test('theme changes inside the preview reach the saved document', async ({ page }) => {
  await gotoApp(page);
  await page.locator('[data-sample="zh"]').click();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('一座城市的骑行一年');

  await frame.locator('[data-action="theme"]').evaluate((element) => {
    (element as HTMLElement).click();
  });
  await frame.locator('[data-theme-choice="ink"]').evaluate((element) => {
    (element as HTMLElement).click();
  });
  await expect(page.locator('[data-theme-choice="ink"]')).toHaveAttribute('aria-pressed', 'true');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download').click(),
  ]);
  const file = await download.path();
  if (file === null) {
    throw new Error('Download did not produce a file');
  }

  const html = await readFile(file, 'utf8');
  const match = /<script[^>]*\bid=["']anytox-doc["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  expect(match).not.toBeNull();
  const saved = JSON.parse(match?.[1] ?? '{}') as { theme?: string };
  expect(saved.theme).toBe('ink');
});

test('pasted HTML converts through the dynamic importer', async ({ page }) => {
  await gotoApp(page);
  const snippet =
    '<!doctype html><html><head><title>Pasted HTML</title></head><body><article><h1>Pasted HTML</h1><p>This short page was pasted into the converter to check the HTML importer.</p></article></body></html>';
  await page.locator('#paste-text').fill(snippet);
  await page.locator('#convert').click();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('Pasted HTML');
  await expect(page.locator('#status')).toHaveText('');
});

test('CSV upload renders a chart and download embeds the document title', async ({ page }) => {
  await gotoApp(page);
  await page.setInputFiles('#file-input', path.resolve('test', 'fixtures', 'yearly.csv'));

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('svg').first()).toBeVisible();
  const title = (await frame.locator('h1').textContent())?.trim() ?? '';
  expect(title).not.toBe('');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download').click(),
  ]);

  expect(download.suggestedFilename()).toBe(`${title}.html`);
  const file = await download.path();
  if (file === null) {
    throw new Error('Download did not produce a file');
  }

  const html = await readFile(file, 'utf8');
  const match = /<script[^>]*\bid=["']anytox-doc["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  expect(match).not.toBeNull();
  const saved = JSON.parse(match?.[1] ?? '{}') as { title?: string };
  expect(saved.title).toBe(title);
});

test('PDF conversion runs through the code-split importer', async ({ page }) => {
  const consoleErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    consoleErrors.push(error.message);
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin !== origin
    ) {
      externalRequests.push(request.url());
    }
  });

  await gotoApp(page);
  const bytes = makePdf(
    [['AnyToX PDF Sample', '1 Introduction', 'This document was converted in the browser.']],
    { title: 'AnyToX PDF Sample' },
  );
  await page.setInputFiles('#file-input', {
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(bytes),
  });

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('AnyToX PDF Sample');
  expect(consoleErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('mobile layout has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoApp(page);
  await page.locator('[data-sample="zh"]').click();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('一座城市的骑行一年');

  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
  }));

  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth);
  expect(sizes.bodyWidth).toBeLessThanOrEqual(sizes.innerWidth);
});

test('header keeps at least 8px between wordmark, language switch, and GitHub link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoApp(page);

  const boxes = await page.evaluate(() => {
    const selectors = ['.wordmark', '.lang-switch', '#repo-link'];
    return selectors.map((selector) => {
      const element = document.querySelector(selector);
      if (element === null) {
        return null;
      }
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width };
    });
  });

  expect(boxes.every((box) => box !== null)).toBe(true);
  const [wordmark, language, repo] = boxes;
  expect((language?.left ?? 0) - (wordmark?.right ?? 0)).toBeGreaterThanOrEqual(8);
  expect((repo?.left ?? 0) - (language?.right ?? 0)).toBeGreaterThanOrEqual(8);
  await expect(page.locator('#repo-link')).toHaveAccessibleName(/github/i);
});

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
};

function completionJson(outline: unknown): string {
  return JSON.stringify({
    choices: [{ message: { role: 'assistant', content: JSON.stringify(outline) } }],
  });
}

async function expandAiPanel(page: Page): Promise<void> {
  await page.locator('#ai-panel summary').click();
}

async function chooseOpenRouter(page: Page): Promise<void> {
  await page.locator('#ai-base-url').fill('https://openrouter.ai/api/v1');
  await page.locator('#ai-model').fill('some/model');
}

test('the AI panel starts empty and asks for a base URL, model, and key', async ({ page }) => {
  let requests = 0;
  await page.route('https://**/*chat/completions', async (route) => {
    requests += 1;
    await route.abort();
  });

  await gotoApp(page);
  await page.locator('[data-lang="en"]').click();
  await page.locator('[data-sample="zh"]').click();
  await expandAiPanel(page);

  await expect(page.locator('#ai-base-url')).toHaveValue('');
  await expect(page.locator('#ai-model')).toHaveValue('');

  await page.locator('#ai-key').fill('sk-test');
  await page.locator('#ai-arrange').click();
  await expect(page.locator('#ai-status')).toContainText('Enter a base URL');
  expect(requests).toBe(0);
});

test('AI arrange regroups sections but keeps the author headings', async ({ page }) => {
  const outline = {
    title: '一座城市的骑行一年',
    sections: [
      { heading: 'AI 开篇', from: 0, to: 0 },
      { heading: 'AI 数据', from: 1, to: 2 },
      { heading: 'AI 去向', from: 3, to: 4 },
      { heading: 'AI 路线', from: 5, to: 6 },
    ],
  };

  await page.route('https://openrouter.ai/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
      body: completionJson(outline),
    });
  });

  await gotoApp(page);
  await page.locator('[data-lang="en"]').click();
  await page.locator('[data-sample="zh"]').click();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('一座城市的骑行一年');

  await expandAiPanel(page);
  await chooseOpenRouter(page);
  await page.locator('#ai-key').fill('sk-test');
  await page.locator('#ai-arrange').click();

  await expect(frame.locator('h2')).toHaveText(['全年概况', '骑行去了哪里', '一次骑行的路径']);
  await expect(page.locator('#ai-status')).toHaveText('');
});

test('AI arrange shows an inline error when the key is rejected', async ({ page }) => {
  await page.route('https://openrouter.ai/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await route.fulfill({
      status: 401,
      headers: { ...CORS_HEADERS, 'content-type': 'text/plain' },
      body: 'unauthorized',
    });
  });

  await gotoApp(page);
  await page.locator('[data-lang="en"]').click();
  await page.locator('[data-sample="zh"]').click();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('一座城市的骑行一年');

  await expandAiPanel(page);
  await chooseOpenRouter(page);
  await page.locator('#ai-key').fill('bad-key');
  await page.locator('#ai-arrange').click();

  await expect(page.locator('#ai-status')).toHaveText('The key was rejected.');
});

test('on a phone the result scrolls into view after converting', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoApp(page);
  await page.locator('[data-sample="zh"]').click();
  await expect(page.frameLocator('#preview').locator('h1')).toHaveText('一座城市的骑行一年');
  await expect
    .poll(async () => (await page.locator('#preview').boundingBox())?.y ?? 9999)
    .toBeLessThan(844 / 2);
});

test('theme and view can be chosen before any document is loaded', async ({ page }) => {
  await gotoApp(page);
  await expect(page.locator('#download')).toBeDisabled();
  await page.locator('[data-theme-choice="ink"]').click();
  await expect(page.locator('[data-theme-choice="ink"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-view-choice="deck"]').click();
  await expect(page.locator('[data-view-choice="deck"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('[data-sample="zh"]').click();
  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('一座城市的骑行一年');
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'ink');
  await expect(page.locator('#download')).toBeEnabled();
});
