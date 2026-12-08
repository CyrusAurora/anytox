import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiStructure, structure } from '../src/llm/structure.js';
import type { Doc } from '../src/schema.js';

const cfg = {
  baseURL: 'https://llm.test/v1',
  apiKey: 'sk-test',
  model: 'test-model',
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function completion(content: unknown, usage?: Record<string, number>): unknown {
  return {
    choices: [{ message: { role: 'assistant', content: JSON.stringify(content) } }],
    ...(usage ? { usage } : {}),
  };
}

function requestMessages(
  fetchMock: ReturnType<typeof vi.fn>,
  index: number,
): Array<{ role: string; content: string }> {
  const call = fetchMock.mock.calls[index] as unknown[];
  const init = call[1] as { body?: string } | undefined;
  const body = JSON.parse(init?.body ?? '{}') as { messages?: unknown };
  return Array.isArray(body.messages)
    ? (body.messages as Array<{ role: string; content: string }>)
    : [];
}

function sourceDoc(): Doc {
  return {
    v: 1,
    title: 'Source Title',
    sections: [
      {
        id: 's1',
        heading: 'Original',
        blocks: [
          { t: 'p', text: 'First paragraph.' },
          { t: 'p', text: 'Second paragraph.' },
          { t: 'h', text: 'Existing Heading', level: 3 },
          { t: 'p', text: 'Third paragraph.' },
        ],
      },
    ],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('outline structuring', () => {
  it('assembles sections from deterministic blocks and drops duplicate headings', async () => {
    const outline = {
      title: 'Source Title',
      subtitle: 'First paragraph.',
      sections: [
        { heading: 'Opening', from: 0, to: 1, layout: 'stack', notes: 'Keep it brief.' },
        { heading: 'Existing Heading', from: 2, to: 3 },
      ],
      highlights: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(completion(outline, {
      prompt_tokens: 2,
      completion_tokens: 3,
    })));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.attempts).toBe(1);
    expect(result.fallback).toBeUndefined();
    expect(result.doc.title).toBe('Source Title');
    expect(result.doc.subtitle).toBe('First paragraph.');
    expect(result.doc.sections.map((section) => section.heading)).toEqual([
      'Original',
      'Existing Heading',
    ]);
    expect(result.doc.sections[0].layout).toBe('stack');
    expect(result.doc.sections[0].notes).toBe('Keep it brief.');
    expect(result.doc.sections[0].blocks.map((block) => ('text' in block ? block.text : block.t))).toEqual([
      'First paragraph.',
      'Second paragraph.',
    ]);
    expect(result.doc.sections[1].blocks.map((block) => ('text' in block ? block.text : block.t))).toEqual([
      'Third paragraph.',
    ]);
    expect(result.usage).toMatchObject({ promptTokens: 2, completionTokens: 3 });
  });

  it('keeps hero for a short section with at most two blocks', async () => {
    const outline = {
      title: 'Source Title',
      sections: [
        { heading: 'Opening', from: 0, to: 0, layout: 'hero' },
        { heading: 'Rest', from: 1, to: 3 },
      ],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);

    expect(result.doc.sections[0].layout).toBe('hero');
  });

  it('downgrades hero sections with more than two blocks', async () => {
    const outline = {
      title: 'Source Title',
      sections: [{ heading: 'Opening', from: 0, to: 3, layout: 'hero' }],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);

    expect(result.doc.sections[0].blocks.length).toBeGreaterThan(2);
    expect(result.doc.sections[0].layout).toBe('auto');
  });

  it('downgrades hero sections with 300 characters or more of text', async () => {
    const doc: Doc = {
      v: 1,
      title: 'Long hero',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'p', text: 'a'.repeat(200) },
            { t: 'p', text: 'b'.repeat(100) },
          ],
        },
      ],
    };
    const outline = {
      title: 'Long hero',
      sections: [{ heading: 'Opening', from: 0, to: 1, layout: 'hero' }],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await aiStructure(doc, 'ignored', cfg);

    expect(result.doc.sections[0].blocks).toHaveLength(2);
    expect(result.doc.sections[0].layout).toBe('auto');
  });

  it('keeps an existing heading block when it is not used as a section heading', async () => {
    const outline = {
      title: 'Source Title',
      sections: [{ heading: 'A different heading', from: 0, to: 3 }],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);
    const headings = result.doc.sections
      .flatMap((section) => section.blocks)
      .filter((block) => block.t === 'h')
      .map((block) => (block.t === 'h' ? block.text : ''));

    expect(headings).toEqual(['Existing Heading']);
  });

  it('repairs a contiguity violation once and succeeds', async () => {
    const invalid = {
      title: 'Source Title',
      sections: [
        { heading: 'Opening', from: 0, to: 0 },
        { heading: 'Ending', from: 2, to: 3 },
      ],
    };
    const valid = {
      title: 'Source Title',
      sections: [
        { heading: 'Opening', from: 0, to: 1 },
        { heading: 'Ending', from: 2, to: 3 },
      ],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion(invalid, { prompt_tokens: 2, completion_tokens: 3 })))
      .mockResolvedValueOnce(jsonResponse(completion(valid, { prompt_tokens: 4, completion_tokens: 5 })));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.attempts).toBe(2);
    expect(result.usage).toMatchObject({ promptTokens: 6, completionTokens: 8 });
    expect(result.doc.sections.map((section) => section.heading)).toEqual(['Original', 'Ending']);
    expect(JSON.stringify(requestMessages(fetchMock, 1))).toContain('expected 1, got 2');
  });

  it('falls back to the deterministic doc when repair still fails', async () => {
    const invalid = {
      title: 'Source Title',
      sections: [{ heading: 'Only', from: 1, to: 1 }],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion(invalid)))
      .mockResolvedValueOnce(jsonResponse(completion(invalid)));
    vi.stubGlobal('fetch', fetchMock);

    const doc = sourceDoc();
    const result = await aiStructure(doc, 'ignored', cfg);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.attempts).toBe(2);
    expect(result.fallback).toBe(true);
    expect(result.doc).toEqual(doc);
  });

  it('promotes short paragraph highlights and ignores invalid ones', async () => {
    const doc: Doc = {
      v: 1,
      title: 'Highlights',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'p', text: 'A short quote.' },
            { t: 'p', text: `A very long paragraph. ${'word '.repeat(70)}` },
            { t: 'p', text: 'A short callout.' },
            { t: 'p', text: 'Plain paragraph.' },
          ],
        },
      ],
    };
    const outline = {
      title: 'Highlights',
      sections: [
        { heading: 'One', from: 0, to: 0 },
        { heading: 'Two', from: 1, to: 1 },
        { heading: 'Three', from: 2, to: 2 },
        { heading: 'Four', from: 3, to: 3 },
      ],
      highlights: [
        { unit: 0, as: 'quote' },
        { unit: 0, as: 'callout' },
        { unit: 1, as: 'callout' },
        { unit: 2, as: 'callout' },
      ],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await aiStructure(doc, 'ignored', cfg);
    const blocks = result.doc.sections.map((section) => section.blocks[0]);

    expect(blocks[0]).toEqual({ t: 'quote', text: 'A short quote.' });
    expect(blocks[1]?.t).toBe('p');
    expect(blocks[2]).toEqual({ t: 'callout', text: 'A short callout.' });
    expect(blocks[3]?.t).toBe('p');
  });

  it('chunks inputs over 400 units and keeps global indices', async () => {
    const blocks = Array.from({ length: 401 }, (_value, index) => ({
      t: 'p' as const,
      text: `Paragraph ${index}.`,
    }));
    const doc: Doc = { v: 1, title: 'Long', sections: [{ id: 's1', blocks }] };
    const first = {
      title: 'Long',
      sections: [{ heading: 'First half', from: 0, to: 399 }],
    };
    const second = {
      title: 'Long',
      sections: [{ heading: 'Last unit', from: 400, to: 400 }],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion(first)))
      .mockResolvedValueOnce(jsonResponse(completion(second)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(doc, 'ignored', cfg);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.doc.sections).toHaveLength(2);
    expect(result.doc.sections.flatMap((section) => section.blocks)).toHaveLength(401);
    expect(result.doc.sections[1].blocks[0]).toEqual({ t: 'p', text: 'Paragraph 400.' });

    const firstPrompt = requestMessages(fetchMock, 0).map((message) => message.content).join('\n');
    const secondPrompt = requestMessages(fetchMock, 1).map((message) => message.content).join('\n');
    expect(firstPrompt).toContain('[0] p: Paragraph 0.');
    expect(firstPrompt).toContain('[399] p: Paragraph 399.');
    expect(firstPrompt).not.toContain('[400] p:');
    expect(secondPrompt).toContain('[400] p: Paragraph 400.');
  });

  it('imports the source deterministically before outlining', async () => {
    const outline = {
      title: 'Article',
      sections: [
        { heading: 'Part One', from: 0, to: 0 },
        { heading: 'Part Two', from: 1, to: 1 },
      ],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await structure(
      { text: '# Article\n\n## Part One\n\nAlpha text.\n\n## Part Two\n\nBeta text.', name: 'a.md' },
      cfg,
    );

    expect(result.doc.title).toBe('Article');
    expect(result.doc.sections.map((section) => section.heading)).toEqual(['Part One', 'Part Two']);
    expect(result.doc.sections[0].blocks).toEqual([{ t: 'p', text: 'Alpha text.' }]);
    expect(result.doc.sections[1].blocks).toEqual([{ t: 'p', text: 'Beta text.' }]);
  });

  it('keeps source headings and title when the model renames them', async () => {
    const outline = {
      title: 'Generic Report',
      sections: [
        { heading: 'Interactive Callout and Trip Insights', from: 0, to: 0 },
        { heading: 'Trip Insights', from: 1, to: 1 },
      ],
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(completion(outline)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await structure(
      {
        text:
          '# City Report\n\n## The year at a glance\n\nRidership grew.\n\n' +
          '## Where people ride\n\nBuses and trains.',
        name: 'city.md',
      },
      cfg,
    );

    expect(result.doc.title).toBe('City Report');
    expect(result.doc.sections.map((section) => section.heading)).toEqual([
      'The year at a glance',
      'Where people ride',
    ]);

    const prompt = requestMessages(fetchMock, 0).map((message) => message.content).join('\n');
    expect(prompt).toContain('[0] (section: "The year at a glance") p: Ridership grew.');
    expect(prompt).toContain('[1] (section: "Where people ride") p: Buses and trains.');
  });

  it('leaves an unheaded intro before headed sections without a heading', async () => {
    const outline = {
      title: 'City Report',
      sections: [
        { heading: 'Introduction', from: 0, to: 0 },
        { heading: 'Renamed', from: 1, to: 1 },
      ],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await structure(
      {
        text:
          '# City Report\n\nThe subtitle line.\n\nA short intro.\n\n## The year at a glance\n\nRidership grew.',
        name: 'city.md',
      },
      cfg,
    );

    expect(result.doc.sections.map((section) => section.heading)).toEqual([
      undefined,
      'The year at a glance',
    ]);
    expect(result.doc.subtitle).toBe('The subtitle line.');
  });

  it('uses model headings for sections that have no source heading', async () => {
    const outline = {
      title: 'Renamed Essay',
      sections: [
        { heading: 'Left', from: 0, to: 0 },
        { heading: 'Right', from: 1, to: 1 },
      ],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await structure(
      { text: 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.', name: 'essay.txt' },
      cfg,
    );

    expect(result.doc.sections.map((section) => section.heading)).toEqual(['Left', 'Right']);
  });

  it('uses the model title when the deterministic title is only the file-name fallback', async () => {
    const outline = {
      title: 'Better Title',
      sections: [
        { heading: 'One', from: 0, to: 0 },
        { heading: 'Two', from: 1, to: 1 },
      ],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await structure(
      { text: `${'A'.repeat(70)}.\n\nSecond paragraph.`, name: 'notes.txt' },
      cfg,
    );

    expect(result.doc.title).toBe('Better Title');
    expect(result.doc.sections.map((section) => section.heading)).toEqual(['One', 'Two']);
  });

  it('keeps table and chart blocks in their deterministic form', async () => {
    const doc: Doc = {
      v: 1,
      title: 'Data',
      sections: [
        {
          id: 's1',
          blocks: [
            { t: 'p', text: 'See the table.' },
            { t: 'chart', type: 'bar', from: 't1', x: 'year', y: ['revenue'] },
            { t: 'table', id: 't1', cols: ['year', 'revenue'], rows: [[2020, 10], [2021, 20]] },
          ],
        },
      ],
    };
    const outline = {
      title: 'Data',
      sections: [{ heading: 'Data', from: 0, to: 1 }],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await aiStructure(doc, 'ignored', cfg);

    expect(result.doc.sections[0].blocks.map((block) => block.t)).toEqual(['p', 'chart', 'table']);
    expect(result.doc.sections[0].blocks[2]).toMatchObject({
      t: 'table',
      rows: [[2020, 10], [2021, 20]],
    });
  });

  it('merges assets from the structure input', async () => {
    const outline = {
      title: 'Asset',
      sections: [{ heading: 'Asset', from: 0, to: 0 }],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await structure(
      {
        text: '# Asset\n\nBody text.',
        name: 'asset.md',
        assets: { 'photo.png': 'data:image/png;base64,AA' },
      },
      cfg,
    );

    expect(result.doc.assets).toEqual({ 'photo.png': 'data:image/png;base64,AA' });
  });

  it('returns an empty deterministic doc without calling the model', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const doc: Doc = { v: 1, title: 'Empty', sections: [] };

    const result = await aiStructure(doc, '', cfg);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.attempts).toBe(0);
    expect(result.doc.title).toBe('Empty');
    expect(result.doc.sections).toEqual([]);
  });

  it('repairs malformed outline fields and reports every issue', async () => {
    const invalid = {
      title: '',
      subtitle: 42,
      sections: [
        null,
        { heading: '', from: 0, to: 0, layout: 'grid', notes: 1 },
        { heading: 'Bad range', from: 'x', to: 1 },
      ],
      highlights: [{ unit: 'x', as: 'quote' }, { unit: 0, as: 'shout' }],
    };
    const valid = {
      title: 'Source Title',
      sections: [{ heading: 'All', from: 0, to: 3 }],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion(invalid)))
      .mockResolvedValueOnce(jsonResponse(completion(valid)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);
    const repair = requestMessages(fetchMock, 1).map((message) => message.content).join('\n');

    expect(result.attempts).toBe(2);
    expect(repair).toContain('title must be a non-empty string');
    expect(repair).toContain('subtitle must be a string');
    expect(repair).toContain('sections/0');
    expect(repair).toContain('heading must be a non-empty string');
    expect(repair).toContain('layout must be auto, stack, split, or hero');
    expect(repair).toContain('notes must be a string');
    expect(repair).toContain('unit must be an integer');
    expect(repair).toContain('as must be quote or callout');
  });

  it('falls back when the reply is not a JSON object', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(jsonResponse({ choices: [{ message: { role: 'assistant', content: '[]' } }] })),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);

    expect(result.fallback).toBe(true);
    expect(result.doc).toEqual(sourceDoc());
  });

  it('detects malformed ranges, long headings, and out-of-range highlights', async () => {
    const invalid = {
      title: 42,
      subtitle: '   ',
      sections: [
        { heading: 'Opening', from: 0, to: 0 },
        { heading: 'Missing end', from: 1 },
        { heading: 'Reversed', from: 3, to: 2 },
        { heading: 'Outside', from: 0, to: 99 },
        { heading: 'h'.repeat(61), from: 0, to: 3 },
      ],
      highlights: [{ unit: 99, as: 'quote' }],
    };
    const valid = {
      title: 'Source Title',
      sections: [
        { heading: 'One', from: 0, to: 1 },
        { heading: 'Two', from: 2, to: 3 },
      ],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion(invalid)))
      .mockResolvedValueOnce(jsonResponse(completion(valid)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);
    const repair = requestMessages(fetchMock, 1).map((message) => message.content).join('\n');

    expect(result.attempts).toBe(2);
    expect(repair).toContain('title must be a non-empty string');
    expect(repair).toContain('to must be an integer');
  });

  it('reports invalid section ranges and highlights after a structurally valid outline', async () => {
    const invalid = {
      title: 'Source Title',
      sections: [
        { heading: 'Opening', from: 0, to: 0 },
        { heading: 'Reversed', from: 3, to: 2 },
        { heading: 'Outside', from: 0, to: 99 },
        { heading: 'h'.repeat(61), from: 0, to: 3 },
      ],
      highlights: [{ unit: 99, as: 'quote' }],
    };
    const valid = {
      title: 'Source Title',
      sections: [
        { heading: 'One', from: 0, to: 1 },
        { heading: 'Two', from: 2, to: 3 },
      ],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion(invalid)))
      .mockResolvedValueOnce(jsonResponse(completion(valid)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);
    const repair = requestMessages(fetchMock, 1).map((message) => message.content).join('\n');

    expect(result.attempts).toBe(2);
    expect(repair).toContain('to must be greater than or equal to from');
    expect(repair).toContain('range must stay within units 0..3');
    expect(repair).toContain('heading must be 60 characters or fewer');
    expect(repair).toContain('unit must be within units 0..3');
  });

  it('rejects non-array sections and highlights', async () => {
    const valid = {
      title: 'Source Title',
      sections: [
        { heading: 'One', from: 0, to: 1 },
        { heading: 'Two', from: 2, to: 3 },
      ],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(completion({ title: 'Source Title', sections: 'nope', highlights: 'nope' })),
      )
      .mockResolvedValueOnce(jsonResponse(completion(valid)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);
    const repair = requestMessages(fetchMock, 1).map((message) => message.content).join('\n');

    expect(result.attempts).toBe(2);
    expect(repair).toContain('sections must be an array');
    expect(repair).toContain('highlights must be an array');
    expect(result.doc.sections.map((section) => section.heading)).toEqual(['Original', 'Two']);
  });

  it('rejects an outline with no sections', async () => {
    const valid = {
      title: 'Source Title',
      sections: [{ heading: 'All', from: 0, to: 3 }],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(completion({ title: 'Source Title', sections: [], highlights: [] })),
      )
      .mockResolvedValueOnce(jsonResponse(completion(valid)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);
    const repair = requestMessages(fetchMock, 1).map((message) => message.content).join('\n');

    expect(result.attempts).toBe(2);
    expect(repair).toContain('sections must cover units 0 through 3');
    expect(result.fallback).toBeUndefined();
  });

  it('keeps images, nested list items, and trailing blocks from source units', async () => {
    const doc: Doc = {
      v: 1,
      title: 'Mixed',
      sections: [
        {
          id: 's1',
          heading: 'Mixed',
          blocks: [
            { t: 'img', src: 'https://example.test/a.png', caption: 'Caption only' },
            { t: 'list', items: ['one', { text: 'two', items: ['nested'] }] },
            { t: 'p', text: 'Body.' },
            { t: 'divider' },
          ],
        },
      ],
    };
    const outline = {
      title: 'Mixed',
      sections: [{ heading: 'Mixed', from: 0, to: 2 }],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await aiStructure(doc, 'ignored', cfg);
    const blocks = result.doc.sections[0].blocks;

    expect(blocks.map((block) => block.t)).toEqual(['img', 'list', 'p', 'divider']);
    expect(blocks[0]).toMatchObject({ t: 'img', caption: 'Caption only' });
    expect(blocks[1]).toMatchObject({
      t: 'list',
      items: ['one', { text: 'two', items: ['nested'] }],
    });
    expect(blocks[3]).toEqual({ t: 'divider' });
  });

  it('falls back with usage when every outline attempt has invalid ranges', async () => {
    const invalid = {
      title: 'Source Title',
      sections: [{ heading: 'Only', from: 1, to: 1 }],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(completion(invalid, { total_tokens: 5 })))
      .mockResolvedValueOnce(jsonResponse(completion(invalid, { total_tokens: 6 })));
    vi.stubGlobal('fetch', fetchMock);

    const result = await aiStructure(sourceDoc(), 'ignored', cfg);

    expect(result.fallback).toBe(true);
    expect(result.usage).toEqual({ totalTokens: 11 });
  });

  it('treats a whitespace-only source title as missing', async () => {
    const doc: Doc = {
      v: 1,
      title: '   ',
      sections: [{ id: 's1', blocks: [{ t: 'p', text: 'Body.' }] }],
    };
    const outline = {
      title: 'Model Title',
      sections: [{ heading: 'Body', from: 0, to: 0 }],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(completion(outline))));

    const result = await aiStructure(doc, 'Body.', cfg);

    expect(result.doc.title).toBe('Model Title');
  });
});
