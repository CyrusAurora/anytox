import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildExportUrl, parsePaper } from '../src/cli.js';

const FILE = path.resolve('/tmp/example.html');

function params(value: string): URLSearchParams {
  return new URL(value).searchParams;
}

describe('buildExportUrl', () => {
  it('marks PNG exports without changing the view', () => {
    const search = params(buildExportUrl(FILE));

    expect(search.get('export')).toBe('1');
    expect(search.get('view')).toBeNull();
    expect(search.get('print')).toBeNull();
  });

  it('marks deck PDFs and carries the paper size', () => {
    const search = params(buildExportUrl(FILE, { deck: true, paper: 'letter' }));

    expect(search.get('export')).toBe('1');
    expect(search.get('view')).toBe('deck');
    expect(search.get('print')).toBe('deck');
    expect(search.get('paper')).toBe('letter');
  });

  it('opens a deck at the requested slide', () => {
    const url = new URL(buildExportUrl(FILE, { slide: 3 }));

    expect(url.searchParams.get('export')).toBe('1');
    expect(url.searchParams.get('view')).toBe('deck');
    expect(url.searchParams.get('print')).toBeNull();
    expect(url.hash).toBe('#3');
  });
});

describe('parsePaper', () => {
  it('defaults to A4 and accepts letter', () => {
    expect(parsePaper(undefined)).toBe('a4');
    expect(parsePaper('a4')).toBe('a4');
    expect(parsePaper('letter')).toBe('letter');
  });

  it('rejects unknown paper sizes', () => {
    expect(() => parsePaper('a3')).toThrow(/paper/i);
  });
});
