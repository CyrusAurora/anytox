import { describe, expect, it } from 'vitest';
import { detectKind, importAny } from '../src/import/index.js';
import { validate } from '../src/schema.js';
import type { Doc } from '../src/schema.js';

describe('detectKind', () => {
  it('uses the extension first', () => {
    expect(detectKind({ name: 'a.md' })).toBe('markdown');
    expect(detectKind({ name: 'a.markdown' })).toBe('markdown');
    expect(detectKind({ name: 'a.mdx' })).toBe('markdown');
    expect(detectKind({ name: 'a.csv' })).toBe('csv');
    expect(detectKind({ name: 'a.tsv' })).toBe('csv');
    expect(detectKind({ name: 'a.txt' })).toBe('text');
    expect(detectKind({ name: 'a.pdf' })).toBe('pdf');
    expect(detectKind({ name: 'a.html' })).toBe('html');
    expect(detectKind({ name: 'a.htm' })).toBe('html');
    expect(detectKind({ name: 'a.json' })).toBe('json');
  });

  it('sniffs PDF bytes and HTML text', () => {
    expect(detectKind({ bytes: new TextEncoder().encode('%PDF-1.7') })).toBe('pdf');
    expect(detectKind({ text: '<!doctype html><html></html>' })).toBe('html');
    expect(detectKind({ text: '  <html lang="en"></html>' })).toBe('html');
  });

  it('sniffs consistent delimiters on the first lines', () => {
    expect(detectKind({ text: 'a,b\n1,2\n3,4' })).toBe('csv');
    expect(detectKind({ text: 'a\tb\n1\t2' })).toBe('csv');
    expect(detectKind({ text: 'a;b\n1;2' })).toBe('csv');
  });

  it('sniffs markdown markers, then falls back to text', () => {
    expect(detectKind({ text: '# Title\n\nBody' })).toBe('markdown');
    expect(detectKind({ text: '| a | b |\n| --- | --- |\n| 1 | 2 |' })).toBe('markdown');
    expect(detectKind({ text: '```\ncode\n```' })).toBe('markdown');
    expect(detectKind({ text: 'Just a line of text.' })).toBe('text');
  });

  it('uses MIME types as a fallback', () => {
    expect(detectKind({ mime: 'text/csv; charset=utf-8' })).toBe('csv');
    expect(detectKind({ mime: 'application/pdf' })).toBe('pdf');
  });
});

describe('importAny', () => {
  it('dispatches markdown, csv, and text', async () => {
    const markdown = await importAny({ name: 'note.md', text: '# Hello\n\nWorld.' });
    expect(markdown.title).toBe('Hello');
    expect(validate(markdown)).toEqual([]);

    const csv = await importAny({ text: 'year,value\n2020,1\n2021,2\n2022,3' });
    expect(csv.sections[0].heading).toBe('Overview');
    expect(validate(csv)).toEqual([]);

    const text = await importAny({ name: 'memo.txt', text: 'Memo\n\nBody text.' });
    expect(text.title).toBe('Memo');
    expect(validate(text)).toEqual([]);
  });

  it('decodes byte input', async () => {
    const doc = await importAny({
      name: 'note.md',
      bytes: new TextEncoder().encode('# Bytes\n\nImported from bytes.'),
    });
    expect(doc.title).toBe('Bytes');
  });

  it('requires bytes for PDF input', async () => {
    await expect(importAny({ name: 'a.pdf' })).rejects.toThrow('import requires text or bytes');
  });

  it('requires text or bytes for supported inputs', async () => {
    await expect(importAny({ name: 'a.md' })).rejects.toThrow('import requires text or bytes');
  });

  it('imports valid Doc JSON files directly', async () => {
    const doc: Doc = {
      v: 1,
      title: 'Saved Doc',
      theme: 'ink',
      view: 'deck',
      sections: [{ id: 's1', heading: 'Intro', blocks: [{ t: 'p', text: 'Hello.' }] }],
    };

    const imported = await importAny({ name: 'saved.json', text: JSON.stringify(doc) });
    expect(imported).toEqual(doc);
    expect(validate(imported)).toEqual([]);
  });

  it('rejects invalid Doc JSON files', async () => {
    await expect(importAny({ name: 'bad.json', text: '{not json' })).rejects.toThrow(
      'Invalid AnyToX document JSON',
    );
    await expect(importAny({ name: 'bad.json', text: '{"v":2,"title":""}' })).rejects.toThrow(
      'Invalid AnyToX document',
    );
  });
});
