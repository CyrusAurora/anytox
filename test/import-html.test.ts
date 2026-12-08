import { describe, expect, it } from 'vitest';
import { importHtml } from '../src/import/html.js';
import { normalize, validate } from '../src/schema.js';
import type { Block, Doc, TableBlock } from '../src/schema.js';

const ARTICLE_BODY = `
<p>The city opened a new riverside park on Saturday, giving residents a long stretch of green space along the water. Families arrived early to walk the paths, and children tried the new playground near the southern gate.</p>
<p>Officials said the project took three years to complete and included more than two hundred trees, a bicycle lane, and a small outdoor stage for community events.</p>
<h2>What visitors can expect</h2>
<p>The park includes walking trails, picnic tables, a playground, and a dock for small boats. A cafe is scheduled to open next spring, and the city plans to add more lighting before winter.</p>
<h2>Funding</h2>
<p>The project was funded through a mix of city funds and a regional grant. Officials expect the park to host concerts and markets throughout the summer season.</p>`;

const NEWS_HTML = `<!doctype html>
<html lang="en">
<head><title>City opens new park | Example Site</title><meta property="og:site_name" content="Example Site"></head>
<body>
<header><nav><a href="/">Home</a><a href="/news">News</a></nav></header>
<main>
<article>
<h1>City opens new park</h1>
${ARTICLE_BODY}
</article>
<aside class="ad">Buy now! Special offer inside.</aside>
</main>
<footer>Copyright 2026. All rights reserved.</footer>
<script>tracking()</script>
</body>
</html>`;

const TABLE_HTML = `<!doctype html>
<html><head><title>Quarterly results | Example Site</title></head>
<body><article>
<h1>Quarterly results</h1>
<p>This report covers the results for the year across all regions and compares them with the prior year. The figures below summarize revenue by quarter, along with notes about seasonal changes and the effect of new products introduced during the period.</p>
<h2>Revenue</h2>
<table>
<thead><tr><th>Quarter</th><th>Revenue</th></tr></thead>
<tbody><tr><td>Q1</td><td>10</td></tr><tr><td>Q2</td><td>20</td></tr><tr><td>Q3</td><td>30</td></tr><tr><td>Q4</td><td>40</td></tr></tbody>
</table>
</article></body></html>`;

const IMAGE_HTML = `<!doctype html>
<html><head><title>New path opens | Example Site</title></head>
<body><article>
<h1>New path opens</h1>
<p>Visitors walked the full length of the new riverside path on opening day, stopping at the overlook and the small pier near the northern entrance. The route connects two neighborhoods that were previously separated by the old rail yard.</p>
<p><img src="/images/park.jpg" alt="Park path"></p>
<p><img src="http://example.com/insecure.jpg" alt="Insecure"></p>
<p><img src="data:image/png;base64,AAAA" alt="Inline"></p>
</article></body></html>`;

const SUFFIX_HTML = `<!doctype html>
<html><head><title>Big news - Example Site</title><meta property="og:site_name" content="Example Site"></head>
<body><article>
<h1>Big news</h1>
<p>The council approved the plan after a long public meeting that drew residents from across the district. Supporters said the change would make the area safer for walking and cycling, while opponents asked for more time to review the cost.</p>
<p>The next step is a detailed design review, expected to take several months, followed by a construction schedule that will be published before the end of the year.</p>
</article></body></html>`;

function blocksOf(doc: Doc): Block[] {
  return doc.sections.flatMap((section) => section.blocks);
}

function tableOf(doc: Doc): TableBlock | undefined {
  return blocksOf(doc).find((block): block is TableBlock => block.t === 'table');
}

describe('importHtml', () => {
  it('extracts a news article without navigation, ads, or footer', () => {
    const doc = importHtml(NEWS_HTML);
    const headings = doc.sections.map((section) => section.heading).filter(Boolean);

    expect(doc.title).toBe('City opens new park');
    expect(headings).toContain('What visitors can expect');
    expect(headings).toContain('Funding');
    expect(doc.subtitle).toContain('The city opened a new riverside park');
    expect(JSON.stringify(doc)).not.toContain('Buy now');
    expect(JSON.stringify(doc)).not.toContain('Copyright 2026');
    expect(JSON.stringify(doc)).not.toContain('Home');
    expect(validate(doc)).toEqual([]);
  });

  it('converts tables to GFM tables', () => {
    const doc = importHtml(TABLE_HTML);
    const table = tableOf(doc);

    expect(table).toBeDefined();
    expect(table?.cols).toEqual(['Quarter', 'Revenue']);
    expect(table?.rows).toEqual([
      ['Q1', 10],
      ['Q2', 20],
      ['Q3', 30],
      ['Q4', 40],
    ]);
    expect(validate(doc)).toEqual([]);
  });

  it('keeps the document when importing an AnyToX file', () => {
    const source = normalize({
      v: 1,
      title: 'Round trip',
      sections: [{ id: 's1', heading: 'Intro', blocks: [{ t: 'p', text: 'Hello.' }] }],
    });
    const json = JSON.stringify(source).replace(/</g, '\\u003c');
    const html = `<!doctype html><html><body><script type="application/json" id="anytox-doc">${json}</script></body></html>`;

    expect(importHtml(html)).toEqual(source);
  });

  it('resolves relative images and drops non-https images', () => {
    const url = 'https://example.com/news/park';
    const doc = importHtml(IMAGE_HTML, { url });
    const sources = blocksOf(doc)
      .filter((block) => block.t === 'img')
      .map((block) => (block.t === 'img' ? block.src : ''));

    expect(sources).toContain('https://example.com/images/park.jpg');
    expect(sources).toContain('data:image/png;base64,AAAA');
    expect(sources).not.toContain('http://example.com/insecure.jpg');
    expect(doc.meta?.source).toBe(url);
    expect(validate(doc)).toEqual([]);
  });

  it('removes dropped linked images without leaving fragments in paragraph text', () => {
    const html =
      '<!doctype html><html><body><p><a href="/x"><img src="http://a/b.png" alt="T"></a>July 2023</p></body></html>';
    const doc = importHtml(html);

    expect(blocksOf(doc).filter((block) => block.t === 'p').map((block) => block.text)).toContain(
      'July 2023',
    );
    expect(JSON.stringify(doc)).not.toContain('http://a/b.png');
    expect(JSON.stringify(doc)).not.toContain('![]');
    expect(validate(doc)).toEqual([]);
  });

  it('keeps linked https images as plain images', () => {
    const html =
      '<!doctype html><html><body><p><a href="/page"><img src="https://cdn.example.com/p.png" alt="Photo"></a></p></body></html>';
    const doc = importHtml(html);
    const images = blocksOf(doc).filter((block) => block.t === 'img');

    expect(images).toEqual([
      { t: 'img', src: 'https://cdn.example.com/p.png', alt: 'Photo' },
    ]);
    expect(JSON.stringify(doc)).not.toContain('/page');
    expect(validate(doc)).toEqual([]);
  });

  it('strips a site-name suffix from the title', () => {
    const doc = importHtml(SUFFIX_HTML);
    expect(doc.title).toBe('Big news');
  });

  it('falls back to the body for short pages', () => {
    const html = `<!doctype html><html><body><nav>Menu</nav><main><h2>Brief note</h2><p>Short text.</p></main><footer>Footer text</footer></body></html>`;
    const doc = importHtml(html);

    expect(doc.sections.some((section) => section.heading === 'Brief note')).toBe(true);
    expect(JSON.stringify(doc)).not.toContain('Menu');
    expect(JSON.stringify(doc)).not.toContain('Footer text');
    expect(validate(doc)).toEqual([]);
  });

  it('promotes h3/h4 headings to sections', () => {
    const html = `<!doctype html><html><body><article><h3>First</h3><p>Body text for the first part of the article, long enough to be considered content by the extractor.</p><h4>Detail</h4><p>More text that belongs under the detail heading.</p></article></body></html>`;
    const doc = importHtml(html);

    expect(doc.sections[0].heading).toBe('First');
    expect(doc.sections[0].blocks).toContainEqual({ t: 'h', text: 'Detail', level: 3 });
  });
});
