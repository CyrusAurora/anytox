import { describe, expect, it } from 'vitest';
import { extractDoc } from '../src/extract.js';
import { renderHtml } from '../src/render/index.js';
import type { Doc } from '../src/schema.js';

const doc: Doc = {
  v: 1,
  title: 'Saved document',
  sections: [{ id: 's1', heading: 'Intro', blocks: [{ t: 'p', text: 'Hello.' }] }],
};

function page(json: string): string {
  return `<!doctype html><html><body><script type="application/json" id="anytox-doc">${json}</script></body></html>`;
}

describe('extractDoc', () => {
  it('reads and validates the embedded document', () => {
    expect(extractDoc(page(JSON.stringify(doc)))).toEqual(doc);
  });

  it('round-trips a document whose rendered body contains both diagram variants', () => {
    const diagramDoc: Doc = {
      v: 1,
      title: 'Flow',
      sections: [
        {
          id: 's1',
          heading: 'Flow',
          blocks: [{ t: 'diagram', text: 'flow LR\nA[Start] --> B[Finish]' }],
        },
      ],
    };
    const html = renderHtml(diagramDoc);

    expect(html).toContain('ax-diagram-lr');
    expect(html).toContain('ax-diagram-td');
    expect(extractDoc(html)).toEqual(diagramDoc);
  });

  it('throws when the script is missing', () => {
    expect(() => extractDoc('<html><body><p>No document.</p></body></html>')).toThrow(
      'AnyToX document script (#anytox-doc) not found',
    );
  });

  it('throws when the JSON is malformed', () => {
    expect(() => extractDoc(page('{not json'))).toThrow('Invalid AnyToX document JSON');
  });

  it('throws when the embedded JSON is not a document', () => {
    expect(() => extractDoc(page('null'))).toThrow('Invalid AnyToX document');
    expect(() => extractDoc(page('null'))).toThrow('/: Document must be an object');
  });

  it('throws when the document fails validation', () => {
    expect(() => extractDoc(page(JSON.stringify({ v: 1, title: '', sections: [] })))).toThrow(
      'Invalid AnyToX document',
    );
  });

  it('finds the document script when the id attribute follows other attributes', () => {
    const html =
      '<html><body><script type="application/json"  id="anytox-doc">' +
      '{"v":1,"title":"T","sections":[]}</' + 'script></body></html>';
    expect(extractDoc(html).title).toBe('T');
  });
});
