import { describe, expect, it } from 'vitest';
import { escapeHtml, inlineToHtml, inlineToText } from '../src/inline.js';

describe('escapeHtml', () => {
  it('escapes markup and quote characters', () => {
    expect(escapeHtml(`<script>"x" & 'y'</script>`)).toBe(
      '&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;',
    );
  });

  it('leaves plain text alone', () => {
    expect(escapeHtml('hello world')).toBe('hello world');
  });
});

describe('inlineToHtml', () => {
  it('escapes HTML before formatting', () => {
    const html = inlineToHtml('<script>alert(1)</script>');
    expect(html).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('renders bold and emphasis', () => {
    expect(inlineToHtml('a **bold** and *em* mix')).toBe('a <strong>bold</strong> and <em>em</em> mix');
  });

  it('renders code without formatting inside', () => {
    expect(inlineToHtml('run `**not bold**` now')).toBe('run <code>**not bold**</code> now');
    expect(inlineToHtml('`<b>`')).toBe('<code>&lt;b&gt;</code>');
    expect(inlineToHtml('``')).toBe('<code></code>');
  });

  it('renders safe links', () => {
    expect(inlineToHtml('[site](https://example.test/a)')).toBe(
      '<a href="https://example.test/a">site</a>',
    );
    expect(inlineToHtml('[site](http://example.test)')).toBe('<a href="http://example.test">site</a>');
    expect(inlineToHtml('[mail](mailto:a@example.test)')).toBe(
      '<a href="mailto:a@example.test">mail</a>',
    );
    expect(inlineToHtml('[jump](#part-2)')).toBe('<a href="#part-2">jump</a>');
  });

  it('formats emphasis inside link labels', () => {
    expect(inlineToHtml('[**bold**](https://example.test)')).toBe(
      '<a href="https://example.test"><strong>bold</strong></a>',
    );
  });

  it('does not create links for unsafe schemes', () => {
    const html = inlineToHtml('[click](javascript:alert(1))');
    expect(html).not.toContain('<a');
    expect(html).not.toContain('href');
    expect(html).toContain('[click](javascript:alert(1))');
  });

  it('rejects data URLs and whitespace-prefixed schemes', () => {
    expect(inlineToHtml('[x](data:text/html,<script>alert(1)</script>)')).not.toContain('<a');
    expect(inlineToHtml('[x]( javascript:alert(1))')).not.toContain('<a');
  });

  it('escapes quotes and ampersands inside hrefs', () => {
    const html = inlineToHtml('[x](https://example.test/?a="b"&c=1)');
    expect(html).toContain('&quot;b&quot;');
    expect(html).toContain('&amp;c=1');
    expect(html).not.toContain('href="https://example.test/?a="b"');
  });

  it('escapes markup in link labels and urls', () => {
    const html = inlineToHtml('[<img src=x>](https://example.test/<x>)');
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).toContain('https://example.test/&lt;x&gt;');
    expect(html).not.toContain('<img');
  });

  it('leaves unmatched markers as text', () => {
    expect(inlineToHtml('2 * 3 = 6')).toBe('2 * 3 = 6');
    expect(inlineToHtml('unclosed `code')).toBe('unclosed `code');
  });
});

describe('inlineToText', () => {
  it('strips formatting markers', () => {
    expect(inlineToText('a **bold** and *em* and `code`')).toBe('a bold and em and code');
  });

  it('keeps link labels and drops destinations', () => {
    expect(inlineToText('see [the docs](https://example.test/docs) now')).toBe('see the docs now');
    expect(inlineToText('[x](javascript:alert(1))')).toBe('x');
  });

  it('does not alter plain text', () => {
    expect(inlineToText('plain <text> & more')).toBe('plain <text> & more');
  });
});
