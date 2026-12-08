import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { importAny, renderHtml } from '../dist/index.js';
import type { Doc } from '../dist/index.js';
import { expect, test } from './base';

function fixture(name: string): string {
  return path.resolve(process.cwd(), 'test', 'fixtures', name);
}

let workDir: string;
let articleUrl: string;
let editableUrl: string;
let deckUrl: string;
let diagramUrl: string;
let sampleUrl: string;
let sampleZhUrl: string;

async function writeDoc(name: string, doc: Doc): Promise<string> {
  const file = path.join(workDir, name);
  await writeFile(file, renderHtml(doc), 'utf8');
  return pathToFileURL(file).href;
}

test.beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anytox-e2e-'));

  const article = await importAny({
    name: 'article-en.md',
    text: readFileSync(fixture('article-en.md'), 'utf8'),
  });
  const report = await importAny({
    name: 'report-zh.md',
    text: readFileSync(fixture('report-zh.md'), 'utf8'),
  });
  const sample = await importAny({
    name: 'city-cycling.en.md',
    text: readFileSync(path.resolve(process.cwd(), 'web', 'samples', 'city-cycling.en.md'), 'utf8'),
  });
  const sampleZh = await importAny({
    name: 'city-cycling.zh.md',
    text: readFileSync(path.resolve(process.cwd(), 'web', 'samples', 'city-cycling.zh.md'), 'utf8'),
  });

  const editable = structuredClone(article);
  const growth = editable.sections[1];
  if (growth === undefined) {
    throw new Error('expected a growth section in the article fixture');
  }
  growth.blocks.unshift({
    t: 'stat',
    label: 'First readers',
    from: 't1',
    col: 'Readers',
    calc: 'first',
  });

  const deck = structuredClone(report);
  for (const section of deck.sections) {
    section.blocks = section.blocks.filter((block) => block.t !== 'img' && block.t !== 'diagram');
  }

  articleUrl = await writeDoc('article.html', article);
  editableUrl = await writeDoc('editable.html', editable);
  deckUrl = await writeDoc('deck.html', deck);
  sampleUrl = await writeDoc('sample.html', sample);
  sampleZhUrl = await writeDoc('sample-zh.html', sampleZh);
  diagramUrl = await writeDoc('diagram.html', {
    v: 1,
    title: 'Diagram',
    sections: [
      {
        id: 's1',
        heading: 'Flow',
        blocks: [
          {
            t: 'diagram',
            text: [
              'flow LR',
              'A[Open the app] --> B[Unlock a bike]',
              'B --> C{Where to?}',
              'C -- Metro --> D[Short hop]',
              'C -- Office --> E[Commute]',
              'D --> F[Park]',
              'E --> F',
            ].join('\n'),
          },
        ],
      },
    ],
  });
});

test.afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

test('page view loads without console errors or external requests', async ({ page }) => {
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
    const protocol = new URL(request.url()).protocol;
    if (protocol !== 'file:' && protocol !== 'data:') {
      externalRequests.push(request.url());
    }
  });

  await page.goto(articleUrl);
  await expect(page.locator('h1')).toHaveText('The Quiet Web');
  await page.waitForTimeout(250);

  expect(consoleErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('diagram fits a 390px viewport with readable, unclipped node labels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(diagramUrl);

  const result = await page.evaluate(() => {
    const visible = Array.from(document.querySelectorAll<SVGSVGElement>('.ax-diagram')).find(
      (svg) => getComputedStyle(svg).display !== 'none' && svg.getBoundingClientRect().width > 0,
    );
    if (visible === undefined) {
      return null;
    }
    visible.scrollIntoView({ block: 'center' });
    const rect = visible.getBoundingClientRect();
    const viewBox = visible.viewBox.baseVal;
    const scale = viewBox.width > 0 ? rect.width / viewBox.width : 1;
    const labels = Array.from(visible.querySelectorAll('.ax-node text'));
    const fonts = labels.map(
      (label) => Number.parseFloat(getComputedStyle(label).fontSize) * scale,
    );
    const clipped = labels.filter((label) => {
      const box = label.getBoundingClientRect();
      return (
        box.left < rect.left - 0.5 ||
        box.right > rect.right + 0.5 ||
        box.top < rect.top - 0.5 ||
        box.bottom > rect.bottom + 0.5
      );
    }).length;
    return {
      variant: visible.getAttribute('class') ?? '',
      rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      fonts,
      clipped,
    };
  });

  expect(result).not.toBeNull();
  expect(result?.variant).toContain('ax-diagram-td');
  expect(result?.rect.left ?? -1).toBeGreaterThanOrEqual(-0.5);
  expect(result?.rect.right ?? Infinity).toBeLessThanOrEqual((result?.viewport.width ?? 0) + 0.5);
  expect(result?.rect.top ?? -1).toBeGreaterThanOrEqual(-0.5);
  expect(result?.rect.bottom ?? Infinity).toBeLessThanOrEqual((result?.viewport.height ?? 0) + 0.5);
  expect(result?.clipped).toBe(0);
  expect(result?.fonts.length ?? 0).toBeGreaterThan(0);
  for (const font of result?.fonts ?? []) {
    expect(font).toBeGreaterThanOrEqual(13);
  }
});

test('deck diagram fills at least 60% of the slide content width on a 1440px viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(diagramUrl);
  await page.keyboard.press('p');
  await expect(page.locator('.ax-counter')).toBeVisible();
  await page.waitForTimeout(50);

  const measure = async (): Promise<{ variant: string; diagram: number; content: number } | null> =>
    page.evaluate(() => {
      const slide = document.querySelector<HTMLElement>('.ax-slide.is-current');
      const inner = slide?.querySelector<HTMLElement>('.ax-slide-inner');
      if (slide === null || slide === undefined || inner === null || inner === undefined) {
        return null;
      }
      const svg = Array.from(inner.querySelectorAll<SVGSVGElement>('.ax-diagram')).find(
        (candidate) =>
          getComputedStyle(candidate).display !== 'none' &&
          candidate.getBoundingClientRect().width > 0,
      );
      if (svg === undefined) {
        return null;
      }
      return {
        variant: svg.getAttribute('class') ?? '',
        diagram: svg.getBoundingClientRect().width,
        content: inner.getBoundingClientRect().width,
      };
    });

  let result = await measure();
  for (let attempt = 0; result === null && attempt < 4; attempt += 1) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(50);
    result = await measure();
  }

  expect(result).not.toBeNull();
  expect(result?.variant).toContain('ax-diagram-lr');
  expect(result?.diagram ?? 0).toBeGreaterThanOrEqual((result?.content ?? 0) * 0.6);
});

test('phone deck uses readable full-screen slides and keeps chrome apart', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(deckUrl);
  await page.keyboard.press('p');
  await expect(page.locator('.ax-counter')).toBeVisible();

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.ax-counter')).toHaveText(/^2 \//);

  const slide = await page.evaluate(() => {
    const current = document.querySelector<HTMLElement>('.ax-slide.is-current');
    const paragraph = current?.querySelector<HTMLElement>('p');
    const inner = current?.querySelector<HTMLElement>('.ax-slide-inner');
    if (current === null || current === undefined || paragraph === null || paragraph === undefined) {
      return null;
    }
    const rect = current.getBoundingClientRect();
    return {
      fontSize: Number.parseFloat(getComputedStyle(paragraph).fontSize),
      width: rect.width,
      height: rect.height,
      transform: getComputedStyle(current).transform,
      innerTransform: inner === null ? '' : getComputedStyle(inner).transform,
      overflowY: getComputedStyle(current).overflowY,
    };
  });

  expect(slide).not.toBeNull();
  expect(slide?.fontSize ?? 0).toBeGreaterThanOrEqual(15);
  expect(slide?.width ?? 0).toBeCloseTo(390, 0);
  expect(slide?.height ?? 0).toBeCloseTo(844, 0);
  expect(slide?.transform).toBe('none');
  expect(slide?.innerTransform).toBe('none');
  expect(slide?.overflowY).toBe('auto');

  const overlap = await page.evaluate(() => {
    const counter = document.querySelector<HTMLElement>('.ax-counter');
    const menu = document.querySelector<HTMLElement>('.ax-toolbar [data-action="more"]');
    if (counter === null || menu === null) {
      return null;
    }
    const a = counter.getBoundingClientRect();
    const b = menu.getBoundingClientRect();
    return !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
  });

  expect(overlap).toBe(false);

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.ax-counter')).toHaveText(/^3 \//);
});

test('page view has no horizontal overflow on mobile and desktop', async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(articleUrl);
    const measurements = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(measurements.scrollWidth).toBeLessThanOrEqual(measurements.innerWidth);
  }
});

test('mobile toolbar shows a floating more button and hides the pill buttons', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(articleUrl);

  const more = page.locator('.ax-toolbar [data-action="more"]');
  await expect(more).toBeVisible();
  const box = await more.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  for (const action of ['view', 'theme', 'edit', 'save', 'export']) {
    await expect(page.locator(`.ax-toolbar [data-action="${action}"]`)).toBeHidden();
  }
});

test('desktop toolbar hides the mobile more button', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(articleUrl);

  await expect(page.locator('.ax-toolbar [data-action="more"]')).toBeHidden();
  await expect(page.locator('.ax-toolbar [data-action="view"]')).toBeVisible();
});

test('p switches to deck and arrow keys advance with hash and counter updates', async ({ page }) => {
  await page.goto(articleUrl);
  await page.keyboard.press('p');

  await expect(page.locator('html')).toHaveAttribute('data-view', 'deck');
  await expect(page.locator('.ax-counter')).toHaveText(/^1 \/ \d+$/);

  const total = await page.locator('.ax-slide').count();
  expect(total).toBeGreaterThan(1);

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.ax-counter')).toHaveText(`2 / ${total}`);
  await expect(page).toHaveURL(/#2$/);
});

test('deck slides keep their content within the slide box', async ({ page }) => {
  await page.goto(deckUrl);
  await page.keyboard.press('p');
  await expect(page.locator('.ax-counter')).toBeVisible();

  const total = await page.locator('.ax-slide').count();
  expect(total).toBeGreaterThan(1);

  for (let index = 0; index < total; index += 1) {
    if (index > 0) {
      await page.keyboard.press('ArrowRight');
    }

    const measurement = await page.evaluate(() => {
      const slide = document.querySelector<HTMLElement>('.ax-slide.is-current');
      const inner = slide?.querySelector<HTMLElement>('.ax-slide-inner');
      if (slide === null || inner === null || inner === undefined) {
        return null;
      }
      const slideStyle = getComputedStyle(slide);
      const available =
        slide.clientHeight -
        (Number.parseFloat(slideStyle.paddingTop) || 0) -
        (Number.parseFloat(slideStyle.paddingBottom) || 0);
      const fit = Number.parseFloat(inner.style.getPropertyValue('--ax-fit')) || 1;
      const innerStyle = getComputedStyle(inner);
      const gap = Number.parseFloat(innerStyle.rowGap || innerStyle.gap) || 0;
      const children = Array.from(inner.children).filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement &&
          getComputedStyle(child).display !== 'none' &&
          !child.classList.contains('ax-notes'),
      );

      let height = 0;
      for (const child of children) {
        const style = getComputedStyle(child);
        height +=
          child.offsetHeight +
          (Number.parseFloat(style.marginTop) || 0) +
          (Number.parseFloat(style.marginBottom) || 0);
      }
      if (children.length > 1) {
        height += gap * (children.length - 1);
      }

      return { content: height * fit, available };
    });

    expect(measurement).not.toBeNull();
    expect(measurement?.content).toBeLessThanOrEqual((measurement?.available ?? 0) + 1);
  }
});

test('print deck slides keep every descendant inside the slide box', async ({ page }) => {
  for (const sample of [sampleUrl, sampleZhUrl]) {
    const url = new URL(sample);
    url.searchParams.set('print', 'deck');
    await page.goto(url.href);
    await page.waitForFunction(() => document.documentElement.dataset.anytoxReady === '1');
    await page.emulateMedia({ media: 'print' });

    const overflow = await page.evaluate(() => {
      const offenders: Array<{ slide: number; element: string; bottom: number; edge: number }> = [];
      document.querySelectorAll<HTMLElement>('.ax-slide').forEach((slide, index) => {
        const edge = slide.getBoundingClientRect().bottom;
        for (const node of Array.from(slide.querySelectorAll<HTMLElement>('*'))) {
          const rect = node.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) {
            continue;
          }
          if (rect.bottom > edge + 1) {
            offenders.push({
              slide: index + 1,
              element: `${node.tagName}.${node.className}`,
              bottom: rect.bottom,
              edge,
            });
          }
        }
      });
      return offenders;
    });

    expect(overflow).toEqual([]);
  }
});

test('edit mode updates the title and a computed stat, and undo restores it', async ({ page }) => {
  await page.goto(editableUrl);
  await page.keyboard.press('e');
  await expect(page.locator('html')).toHaveClass(/ax-editing/);

  const title = page.locator('h1[data-path="/title"]');
  await title.fill('Edited Title');
  await title.press('Enter');
  await expect(page.locator('h1[data-path="/title"]')).toHaveText('Edited Title');

  const stat = page.locator('.ax-stat-value').first();
  const original = (await stat.textContent())?.trim() ?? '';

  const cell = page.locator('td[data-path$="/rows/0/1"]').first();
  await cell.fill('5555');
  await cell.press('Enter');
  await expect.poll(async () => (await stat.textContent())?.replace(/[^0-9]/g, '')).toBe('5555');

  await page.locator('.ax-stat-value').first().click();
  await page.keyboard.press('Control+z');
  await expect(stat).toHaveText(original);
});

test('editing a table cell updates a computed stat in the sample', async ({ page }) => {
  await page.goto(sampleUrl);

  const stat = page.locator('.ax-stat', { hasText: 'Busiest month' }).locator('.ax-stat-value');
  await expect(stat).toHaveText('970 k');

  await page.keyboard.press('e');
  await expect(page.locator('html')).toHaveClass(/ax-editing/);

  const cell = page.locator('td[data-path$="/rows/11/1"]').first();
  await cell.fill('1200');
  await cell.press('Enter');
  await expect(stat).toHaveText('1,200 k');
});

test('save downloads a file whose embedded document has the edited title', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });

  await page.goto(editableUrl);
  await page.keyboard.press('e');
  const title = page.locator('h1[data-path="/title"]');
  await title.fill('Saved Title');
  await title.press('Enter');
  await expect(page.locator('h1[data-path="/title"]')).toHaveText('Saved Title');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-action="save"]').click(),
  ]);

  const file = await download.path();
  expect(file).not.toBeNull();
  const html = await readFile(file as string, 'utf8');
  const match = /<script[^>]*\bid=["']anytox-doc["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  expect(match).not.toBeNull();
  const saved = JSON.parse(match?.[1] ?? '{}') as { title?: string };
  expect(saved.title).toBe('Saved Title');
});

test('theme menu switches the theme and dark mode keeps readable contrast', async ({ page }) => {
  await page.goto(articleUrl);

  await page.locator('[data-action="theme"]').click();
  await page.locator('[data-theme-choice="studio"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'studio');

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => window.matchMedia('(prefers-color-scheme: dark)').matches);

  const ratio = await page.evaluate(() => {
    const parse = (value: string): [number, number, number] => {
      const match = /rgba?\(([^)]+)\)/.exec(value);
      if (match === null) {
        return [0, 0, 0];
      }
      const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
      return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
    };
    const luminance = ([r, g, b]: [number, number, number]): number => {
      const channel = (value: number): number => {
        const normalized = value / 255;
        return normalized <= 0.03928
          ? normalized / 12.92
          : ((normalized + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };

    const style = getComputedStyle(document.body);
    const foreground = luminance(parse(style.color));
    const background = luminance(parse(style.backgroundColor));
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });

  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test('export Markdown downloads a .md file containing the title', async ({ page }) => {
  await page.goto(articleUrl);

  await page.locator('[data-action="export"]').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-action="markdown"]').click(),
  ]);

  expect(download.suggestedFilename()).toMatch(/\.md$/);
  const file = await download.path();
  expect(file).not.toBeNull();
  expect(await readFile(file as string, 'utf8')).toContain('The Quiet Web');
});
