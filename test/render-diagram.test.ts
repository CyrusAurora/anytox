import { describe, expect, it } from 'vitest';
import { parseFlow, renderDiagram } from '../src/render/diagram.js';

const sample = `flow TD
A[Input] --> B[Parse]
B --> C{Valid?}
C -- yes --> D(Render)
C -- no --> B`;

function viewBox(svg: string): { width: number; height: number } {
  const match = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg);
  return { width: match ? Number(match[1]) : 0, height: match ? Number(match[2]) : 0 };
}

function viewBoxWidth(svg: string): number {
  return viewBox(svg).width;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function nodeBoxes(svg: string): Box[] {
  const boxes: Box[] = [];
  const nodes = /<g class="ax-node">([\s\S]*?)<\/g>/g;
  let match: RegExpExecArray | null;
  while ((match = nodes.exec(svg)) !== null) {
    const body = match[1];
    const rect = /<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/.exec(body);
    if (rect) {
      boxes.push({
        x: Number(rect[1]),
        y: Number(rect[2]),
        width: Number(rect[3]),
        height: Number(rect[4]),
      });
      continue;
    }
    const polygon = /<polygon points="([^"]+)"/.exec(body);
    if (polygon) {
      const points = polygon[1].split(/\s+/).map((point) => point.split(',').map(Number));
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      boxes.push({
        x: minX,
        y: minY,
        width: Math.max(...xs) - minX,
        height: Math.max(...ys) - minY,
      });
    }
  }
  return boxes;
}

function labelBoxes(svg: string): Box[] {
  const boxes: Box[] = [];
  const labels = /<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" rx="3" fill="var\(--ax-bg\)"\/>/g;
  let match: RegExpExecArray | null;
  while ((match = labels.exec(svg)) !== null) {
    boxes.push({
      x: Number(match[1]),
      y: Number(match[2]),
      width: Number(match[3]),
      height: Number(match[4]),
    });
  }
  return boxes;
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

describe('parseFlow', () => {
  it('parses nodes, shapes, edges, and edge labels in TD', () => {
    const diagram = parseFlow(sample);

    expect(diagram).not.toBeNull();
    expect(diagram?.direction).toBe('TD');
    expect(diagram?.nodes.map((node) => node.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(diagram?.nodes.find((node) => node.id === 'A')).toMatchObject({
      label: 'Input',
      shape: 'rect',
    });
    expect(diagram?.nodes.find((node) => node.id === 'C')).toMatchObject({
      label: 'Valid?',
      shape: 'diamond',
    });
    expect(diagram?.nodes.find((node) => node.id === 'D')).toMatchObject({
      label: 'Render',
      shape: 'rounded',
    });
    expect(diagram?.edges).toEqual([
      { from: 'A', to: 'B' },
      { from: 'B', to: 'C' },
      { from: 'C', to: 'D', label: 'yes' },
      { from: 'C', to: 'B', label: 'no' },
    ]);
  });

  it('supports LR and defaults to TD', () => {
    expect(parseFlow('flow LR\nA --> B')?.direction).toBe('LR');
    expect(parseFlow('A --> B')?.direction).toBe('TD');
    expect(parseFlow('flow\nA --> B')?.direction).toBe('TD');
  });

  it('keeps bare node ids as both id and label', () => {
    const diagram = parseFlow('A --> B');

    expect(diagram?.nodes).toEqual([
      { id: 'A', label: 'A', shape: 'rect' },
      { id: 'B', label: 'B', shape: 'rect' },
    ]);
  });

  it('returns null for unparseable input', () => {
    expect(parseFlow('A -->')).toBeNull();
    expect(parseFlow('flow XY\nA --> B')).toBeNull();
    expect(parseFlow('<script>')).toBeNull();
    expect(parseFlow('')).toBeNull();
  });

  it('handles redeclared nodes, empty labels, self loops, and duplicate edges', () => {
    const diagram = parseFlow('A --> B\nA(New shape)\nB --> B\nA -- --> B\nA --> B');

    expect(diagram?.nodes.find((node) => node.id === 'A')).toMatchObject({
      label: 'New shape',
      shape: 'rounded',
    });
    expect(diagram?.edges).toEqual([
      { from: 'A', to: 'B' },
      { from: 'B', to: 'B' },
      { from: 'A', to: 'B' },
      { from: 'A', to: 'B' },
    ]);
  });

  it('rejects invalid node tokens in labeled, plain, and bare positions', () => {
    expect(parseFlow('A -- x --> <')).toBeNull();
    expect(parseFlow('A --> <')).toBeNull();
    expect(parseFlow('flow')).toBeNull();
  });
});

describe('renderDiagram', () => {
  it('renders node shapes, arrows, and edge labels', () => {
    const svg = renderDiagram(sample);

    expect(svg).toContain('<svg class="ax-diagram"');
    expect(svg).toContain('<rect');
    expect(svg).toContain('rx="8"');
    expect(svg).toContain('<polygon');
    expect(svg).toMatch(/marker-end="url\(#ax-arrow-td-[a-z0-9]+\)"/);
    expect(svg).toContain('>yes<');
    expect(svg).toContain('>no<');
    expect(svg).toContain('>Input<');
    expect(svg).toContain('>Valid?<');
    expect(svg).toContain('fill="var(--ax-surface)"');
    expect(svg).toContain('currentColor');
  });

  it('emits natural width and height with responsive styling', () => {
    const svg = renderDiagram(sample);
    const size = viewBox(svg);

    expect(svg).toContain('<div class="ax-diagram-wrap">');
    expect(svg).toContain(`width="${size.width}"`);
    expect(svg).toContain(`height="${size.height}"`);
    expect(svg).toContain(`style="--ax-diagram-width:${size.width}px"`);
  });

  it('uses readable node typography and minimum sizing', () => {
    const svg = renderDiagram('A[Hi]');
    const rect = /<g class="ax-node"><rect x="[^"]+" y="[^"]+" width="([^"]+)" height="([^"]+)"/.exec(svg);

    expect(svg).toContain('font-size="14"');
    expect(rect).not.toBeNull();
    expect(Number(rect?.[1])).toBeGreaterThanOrEqual(72);
    expect(Number(rect?.[2])).toBe(30);
  });

  it('draws edges and node borders with muted currentColor strokes', () => {
    const svg = renderDiagram(sample);

    expect(svg).toContain('stroke="currentColor" stroke-opacity="0.45"');
    expect(svg).toContain('stroke="currentColor" stroke-opacity="0.6"');
    expect(svg).not.toContain('var(--ax-line)');
  });

  it('uses small filled arrowheads at the path tip', () => {
    const svg = renderDiagram('A --> B');

    expect(svg).toContain('refX="10"');
    expect(svg).toContain('markerWidth="8"');
    expect(svg).toContain('markerHeight="8"');
    expect(svg).toContain('d="M0 0 L10 5 L0 10 Z"');
    expect(svg).toContain('fill="currentColor" opacity="0.6"');
  });

  it('routes back edges as curves with labeled backgrounds', () => {
    const svg = renderDiagram(sample);

    expect(svg).toMatch(/<path d="M[^"]+ C[^"]+"[^>]*marker-end="url\(#ax-arrow-td-[a-z0-9]+\)"/);
    expect(svg).toContain('fill="var(--ax-bg)"');
  });

  it('renders LR diagrams in both directions', () => {
    const svg = renderDiagram('flow LR\nA[Start] --> B[Finish]');

    expect(svg.match(/<svg\b/g)).toHaveLength(2);
    expect(svg).toContain('<svg class="ax-diagram ax-diagram-lr"');
    expect(svg).toContain('<svg class="ax-diagram ax-diagram-td"');
    expect(svg).toContain('>Start<');
    expect(svg).toContain('>Finish<');
  });

  it('renders a TD diagram only once', () => {
    const svg = renderDiagram('flow TD\nA[Start] --> B[Finish]');

    expect(svg.match(/<svg\b/g)).toHaveLength(1);
    expect(svg).toContain('<svg class="ax-diagram"');
    expect(svg).not.toContain('ax-diagram-lr');
    expect(svg).not.toContain('ax-diagram-td');
  });

  it('handles cycles without hanging', () => {
    const svg = renderDiagram('flow TD\nA --> B\nB --> C\nC -- retry --> B\nC -- done --> D');

    expect(svg).toContain('>A<');
    expect(svg).toContain('>B<');
    expect(svg).toContain('>C<');
    expect(svg).toContain('>D<');
    expect(svg).toContain('>retry<');
    expect(svg).toContain('>done<');
  });

  it('keeps edge labels clear of nodes and each other', () => {
    const svg = renderDiagram(
      [
        'flow LR',
        'A[Open the app] --> B[Unlock a bike]',
        'B --> C{Where to?}',
        'C -- Metro --> D[Short hop]',
        'C -- Office --> E[Commute]',
        'D --> F[Park]',
        'E --> F',
      ].join('\n'),
    );

    const lr = /<svg class="ax-diagram ax-diagram-lr"[\s\S]*?<\/svg>/.exec(svg)?.[0] ?? svg;
    const nodes = nodeBoxes(lr);
    const labels = labelBoxes(lr);
    expect(nodes).toHaveLength(6);
    expect(labels).toHaveLength(2);

    for (const label of labels) {
      for (const node of nodes) {
        expect(intersects(label, node)).toBe(false);
      }
    }
    for (let index = 0; index < labels.length; index += 1) {
      for (let other = index + 1; other < labels.length; other += 1) {
        expect(intersects(labels[index], labels[other])).toBe(false);
      }
    }
  });

  it('counts CJK characters as double width', () => {
    const wide = renderDiagram('A[中文字符测试]');
    const narrow = renderDiagram('A[abcdefgh]');

    expect(viewBoxWidth(wide)).toBeGreaterThan(viewBoxWidth(narrow));
  });

  it('falls back to an escaped code block for unparseable input', () => {
    const svg = renderDiagram('A --> <script>');

    expect(svg).toContain('<pre class="ax-code"><code>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).not.toContain('<script>');
  });

  it('escapes node and edge labels', () => {
    const svg = renderDiagram('A[<input>] -- a&b --> B[<b>"x"</b>]');

    expect(svg).toContain('&lt;input&gt;');
    expect(svg).toContain('a&amp;b');
    expect(svg).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
    expect(svg).not.toContain('<input>');
  });

  it('gives each layout its own arrow marker id', () => {
    const html = renderDiagram('flow LR\nA --> B\nB --> C');
    const ids = [...html.matchAll(/<marker id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) {
      expect(html).toContain(`url(#${id})`);
    }
  });

  it('draws unlabeled and labeled back edges in LR diagrams', () => {
    const unlabeled = renderDiagram('flow LR\nA[Start] --> B[End]\nB --> A');
    const labeled = renderDiagram('flow LR\nA[Start] --> B[End]\nB -- retry --> A');

    expect(unlabeled).toMatch(/<path d="M[^"]+ C[^"]+"/);
    expect(unlabeled).not.toContain('>retry<');
    expect(labeled).toContain('>retry<');
  });

  it('measures every wide character range', () => {
    const wide = renderDiagram('A[ᄀ中가豈︰！￠]');
    const narrow = renderDiagram('A[1234567]');

    expect(viewBoxWidth(wide)).toBeGreaterThan(viewBoxWidth(narrow));
  });

  it('does not parse a line longer than the limit', () => {
    expect(parseFlow(`flow LR\nA[Start] --> B[${'x'.repeat(500)}]`)).toBeNull();
  });
});
