import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBrowser } from '../src/browser.js';
import { main } from '../src/cli.js';
import { renderHtml } from '../src/render/index.js';
import type { Doc } from '../src/schema.js';

const BROWSER = findBrowser();
const REQUIRE_BROWSER = process.env.ANYTOX_REQUIRE_BROWSER === '1';
const RUN = BROWSER !== null || REQUIRE_BROWSER;
const describeExport = RUN ? describe : describe.skip;

const DOC: Doc = {
  v: 1,
  title: 'Export Test',
  subtitle: 'PDF and PNG',
  theme: 'paper',
  sections: [
    { id: 's1', blocks: [{ t: 'p', text: 'A short intro without a heading.' }] },
    { id: 's2', heading: 'First', blocks: [{ t: 'p', text: 'First slide.' }] },
    { id: 's3', heading: 'Second', blocks: [{ t: 'p', text: 'Second slide.' }] },
    { id: 's4', heading: 'Third', blocks: [{ t: 'p', text: 'Third slide.' }] },
    { id: 's5', heading: 'Fourth', blocks: [{ t: 'p', text: 'Fourth slide.' }] },
  ],
};

const dir = mkdtempSync(path.join(tmpdir(), 'anytox-export-test-'));
let fixture = '';
let fixtureUrl = '';

beforeAll(() => {
  fixture = path.join(dir, 'fixture.html');
  writeFileSync(fixture, renderHtml(DOC, { generator: 'AnyToX test' }));
  fixtureUrl = pathToFileURL(fixture).href;
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function requireBrowser(): string {
  if (BROWSER === null) {
    throw new Error('ANYTOX_REQUIRE_BROWSER=1 but no browser was found');
  }
  return BROWSER;
}

function countPages(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s])/g) ?? []).length;
}

function firstMediaBox(pdf: Buffer): [number, number, number, number] {
  const match = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/.exec(
    pdf.toString('latin1'),
  );
  if (match === null) {
    throw new Error('The PDF has no MediaBox');
  }
  return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
}

async function renderedSlideCount(url: string): Promise<number> {
  const browser = await chromium.launch({
    executablePath: requireBrowser(),
    args: ['--no-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForFunction(() => document.documentElement.dataset.anytoxReady === '1');
    return await page.locator('.ax-slide').count();
  } finally {
    await browser.close();
  }
}

interface DecodedPng {
  width: number;
  height: number;
  channels: number;
  pixels: Uint8Array;
}

function paeth(left: number, above: number, corner: number): number {
  const p = left + above - corner;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - above);
  const pc = Math.abs(p - corner);
  if (pa <= pb && pa <= pc) {
    return left;
  }
  return pb <= pc ? above : corner;
}

function decodePng(bytes: Buffer): DecodedPng {
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];

  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) {
        throw new Error('Unsupported PNG format');
      }
      const colorType = data[9];
      channels = colorType === 2 ? 3 : colorType === 6 ? 4 : 0;
      if (channels === 0) {
        throw new Error(`Unsupported PNG color type ${String(colorType)}`);
      }
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const source = y * (stride + 1) + 1;
    const target = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[source + x];
      const left = x >= channels ? pixels[target + x - channels] : 0;
      const above = y > 0 ? pixels[target - stride + x] : 0;
      const corner = y > 0 && x >= channels ? pixels[target - stride + x - channels] : 0;
      let adjusted: number;
      switch (filter) {
        case 0:
          adjusted = value;
          break;
        case 1:
          adjusted = value + left;
          break;
        case 2:
          adjusted = value + above;
          break;
        case 3:
          adjusted = value + Math.floor((left + above) / 2);
          break;
        case 4:
          adjusted = value + paeth(left, above, corner);
          break;
        default:
          throw new Error(`Unsupported PNG filter ${String(filter)}`);
      }
      pixels[target + x] = adjusted & 0xff;
    }
  }

  return { width, height, channels, pixels };
}

function pixel(image: DecodedPng, x: number, y: number): number[] {
  const start = (y * image.width + x) * image.channels;
  return Array.from(image.pixels.subarray(start, start + image.channels));
}

function expectPlainRegion(
  image: DecodedPng,
  x: number,
  y: number,
  width: number,
  height: number,
  reference: number[],
): void {
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      expect(pixel(image, column, row)).toEqual(reference);
    }
  }
}

describeExport('browser export', () => {
  it('writes a deck PDF with one page per rendered slide', async () => {
    requireBrowser();
    const output = path.join(dir, 'deck.pdf');
    const expected = await renderedSlideCount(`${fixtureUrl}?view=deck`);

    const status = await main(['pdf', fixture, '-o', output, '--deck']);

    expect(status).toBe(0);
    const bytes = readFileSync(output);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(countPages(bytes)).toBe(expected);
  }, 120_000);

  it('uses A4 with no margin for page PDFs by default', async () => {
    requireBrowser();
    const output = path.join(dir, 'page.pdf');

    const status = await main(['pdf', fixture, '-o', output]);

    expect(status).toBe(0);
    const [x0, y0, x1, y1] = firstMediaBox(readFileSync(output));
    expect(x0).toBe(0);
    expect(y0).toBe(0);
    expect(Math.abs(x1 - 595)).toBeLessThanOrEqual(1);
    expect(Math.abs(y1 - 842)).toBeLessThanOrEqual(1);
  }, 120_000);

  it('uses US Letter when --paper letter is requested', async () => {
    requireBrowser();
    const output = path.join(dir, 'letter.pdf');

    const status = await main(['pdf', fixture, '-o', output, '--paper', 'letter']);

    expect(status).toBe(0);
    const [, , x1, y1] = firstMediaBox(readFileSync(output));
    expect(Math.abs(x1 - 612)).toBeLessThanOrEqual(1);
    expect(Math.abs(y1 - 792)).toBeLessThanOrEqual(1);
  }, 120_000);

  it('writes a PNG of a deck slide with the requested dimensions and no UI', async () => {
    requireBrowser();
    const output = path.join(dir, 'slide.png');

    const status = await main([
      'png',
      fixture,
      '-o',
      output,
      '--width',
      '800',
      '--height',
      '450',
      '--slide',
      '1',
    ]);

    expect(status).toBe(0);
    const bytes = readFileSync(output);
    expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(bytes.readUInt32BE(16)).toBe(800);
    expect(bytes.readUInt32BE(20)).toBe(450);

    const image = decodePng(bytes);
    const background = pixel(image, image.width - 1, image.height - 1);
    expectPlainRegion(image, image.width - 300, 0, 300, 60, background);
    expectPlainRegion(image, image.width - 200, image.height - 60, 200, 60, background);
  }, 120_000);
});
