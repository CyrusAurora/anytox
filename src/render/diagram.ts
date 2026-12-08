import { escapeHtml } from '../inline.js';

export type FlowDirection = 'TD' | 'LR';
export type NodeShape = 'rect' | 'rounded' | 'diamond';

export interface FlowNode {
  id: string;
  label: string;
  shape: NodeShape;
}

export interface FlowEdge {
  from: string;
  to: string;
  label?: string;
}

export interface FlowDiagram {
  direction: FlowDirection;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

interface ParsedToken {
  id: string;
  label?: string;
  shape?: NodeShape;
}

interface Box {
  node: FlowNode;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Layout {
  boxes: Map<string, Box>;
  layerOf: Map<string, number>;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

const MAX_FLOW_LINE = 400;
const NODE_TOKEN = /^([\p{L}\p{N}_][\p{L}\p{N}_.:-]*)\s*(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})?\s*$/u;
const FONT_SIZE = 14;
const CHAR_WIDTH = 7;
const MIN_WIDTH = 72;
const PAD_X = 12;
const PAD_Y = 8;
const NODE_HEIGHT = FONT_SIZE + PAD_Y * 2;
const DIAMOND_HEIGHT = 64;
const PADDING = 24;
const SIBLING_GAP = 32;
const LAYER_GAP_TD = 56;
const LAYER_GAP_LR = 64;
const LABEL_FONT_SIZE = 12;
const LABEL_CHAR_WIDTH = 7;
const LABEL_PAD = 4;
const LABEL_HEIGHT = LABEL_FONT_SIZE + LABEL_PAD * 2;
const LABEL_GAP = 32;
const BACK_BULGE = 40;

function clean(value: number): number {
  return Number(value.toPrecision(12));
}

function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6)
  );
}

function displayWidth(value: string): number {
  let units = 0;
  for (const char of value) {
    units += isWide(char.codePointAt(0) ?? 0) ? 2 : 1;
  }
  return units;
}

function labelBoxWidth(label: string): number {
  return Math.max(16, displayWidth(label) * LABEL_CHAR_WIDTH + LABEL_PAD * 2);
}

function parseNodeToken(value: string): ParsedToken | null {
  const match = NODE_TOKEN.exec(value.trim());
  if (!match) {
    return null;
  }
  const id = match[1];
  if (match[2] !== undefined) {
    return { id, label: match[2], shape: 'rect' };
  }
  if (match[3] !== undefined) {
    return { id, label: match[3], shape: 'rounded' };
  }
  if (match[4] !== undefined) {
    return { id, label: match[4], shape: 'diamond' };
  }
  return { id };
}

function mergeNode(nodes: Map<string, FlowNode>, token: ParsedToken): void {
  const existing = nodes.get(token.id);
  if (existing === undefined) {
    nodes.set(token.id, {
      id: token.id,
      label: token.label ?? token.id,
      shape: token.shape ?? 'rect',
    });
    return;
  }
  if (token.label !== undefined) {
    existing.label = token.label;
  }
  if (token.shape !== undefined) {
    existing.shape = token.shape;
  }
}

export function parseFlow(text: string): FlowDiagram | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (lines.length === 0 || lines.some((line) => line.length > MAX_FLOW_LINE)) {
    return null;
  }

  let direction: FlowDirection = 'TD';
  let start = 0;
  const header = /^flow(?:\s+(TD|LR))?$/.exec(lines[0]);
  if (header) {
    direction = (header[1] as FlowDirection | undefined) ?? 'TD';
    start = 1;
  } else if (lines[0].startsWith('flow')) {
    return null;
  }

  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];

  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    const labeled = /^(.+?)\s*--\s*(.*?)\s*-->\s*(.+?)$/.exec(line);
    if (labeled) {
      const from = parseNodeToken(labeled[1]);
      const to = parseNodeToken(labeled[3]);
      if (!from || !to) {
        return null;
      }
      mergeNode(nodes, from);
      mergeNode(nodes, to);
      const label = labeled[2].trim();
      edges.push({ from: from.id, to: to.id, ...(label === '' ? {} : { label }) });
      continue;
    }

    const plain = /^(.+?)\s*-->\s*(.+?)$/.exec(line);
    if (plain) {
      const from = parseNodeToken(plain[1]);
      const to = parseNodeToken(plain[2]);
      if (!from || !to) {
        return null;
      }
      mergeNode(nodes, from);
      mergeNode(nodes, to);
      edges.push({ from: from.id, to: to.id });
      continue;
    }

    const token = parseNodeToken(line);
    if (!token) {
      return null;
    }
    mergeNode(nodes, token);
  }

  if (nodes.size === 0) {
    return null;
  }
  return { direction, nodes: [...nodes.values()], edges };
}

function nodeSize(node: FlowNode): { width: number; height: number } {
  const text = displayWidth(node.label) * CHAR_WIDTH;
  if (node.shape === 'diamond') {
    return { width: Math.max(96, text * 1.5 + PAD_X * 2), height: DIAMOND_HEIGHT };
  }
  return { width: Math.max(MIN_WIDTH, text + PAD_X * 2), height: NODE_HEIGHT };
}

function buildLayers(
  nodes: FlowNode[],
  edges: FlowEdge[],
): { layers: FlowNode[][]; layerOf: Map<string, number> } {
  const adjacency = new Map<string, string[]>();
  for (const node of nodes) {
    adjacency.set(node.id, []);
  }
  for (const edge of edges) {
    if (edge.from === edge.to) {
      continue;
    }
    const list = adjacency.get(edge.from);
    if (list !== undefined && !list.includes(edge.to)) {
      list.push(edge.to);
    }
  }

  const state = new Map<string, number>();
  const order: string[] = [];
  const visit = (id: string): void => {
    state.set(id, 1);
    for (const next of adjacency.get(id) ?? []) {
      if ((state.get(next) ?? 0) === 0) {
        visit(next);
      }
    }
    state.set(id, 2);
    order.push(id);
  };
  for (const node of nodes) {
    if ((state.get(node.id) ?? 0) === 0) {
      visit(node.id);
    }
  }
  order.reverse();

  const index = new Map<string, number>();
  order.forEach((id, position) => index.set(id, position));

  const layerOf = new Map<string, number>();
  for (const id of order) {
    layerOf.set(id, 0);
  }
  for (const id of order) {
    const current = layerOf.get(id) ?? 0;
    for (const next of adjacency.get(id) ?? []) {
      if ((index.get(next) ?? -1) > (index.get(id) ?? -1)) {
        layerOf.set(next, Math.max(layerOf.get(next) ?? 0, current + 1));
      }
    }
  }

  const depth = order.reduce((max, id) => Math.max(max, layerOf.get(id) ?? 0), 0);
  const rawLayers: FlowNode[][] = Array.from({ length: depth + 1 }, () => []);
  for (const node of nodes) {
    rawLayers[layerOf.get(node.id) ?? 0].push(node);
  }

  const layerIndex = new Map<number, number>();
  const layers: FlowNode[][] = [];
  rawLayers.forEach((layer, index) => {
    if (layer.length === 0) {
      return;
    }
    layerIndex.set(index, layers.length);
    layers.push(layer);
  });
  for (const [id, index] of layerOf) {
    layerOf.set(id, layerIndex.get(index) ?? 0);
  }
  return { layers, layerOf };
}

function layerGaps(
  layers: FlowNode[][],
  layerOf: Map<string, number>,
  edges: FlowEdge[],
  base: number,
): number[] {
  const gaps = layers.slice(1).map(() => base);
  for (const edge of edges) {
    if (edge.label === undefined) {
      continue;
    }
    const from = layerOf.get(edge.from);
    const to = layerOf.get(edge.to);
    if (from === undefined || to === undefined || to !== from + 1) {
      continue;
    }
    gaps[from] = Math.max(gaps[from], labelBoxWidth(edge.label) + LABEL_GAP);
  }
  return gaps;
}

function layoutTd(
  layers: FlowNode[][],
  sizes: Map<string, { width: number; height: number }>,
  gaps: number[],
): Layout {
  const widths = layers.map((layer) =>
    layer.reduce((sum, node, index) => sum + (sizes.get(node.id)?.width ?? 0) + (index > 0 ? SIBLING_GAP : 0), 0),
  );
  const width = Math.max(...widths, 0) + PADDING * 2;
  const boxes = new Map<string, Box>();
  let y = PADDING;
  let lastGap = 0;

  layers.forEach((layer, layerIndex) => {
    let x = (width - widths[layerIndex]) / 2;
    let height = 0;
    for (const node of layer) {
      const size = sizes.get(node.id);
      if (size === undefined) {
        continue;
      }
      boxes.set(node.id, { node, x, y, width: size.width, height: size.height });
      x += size.width + SIBLING_GAP;
      height = Math.max(height, size.height);
    }
    lastGap = gaps[layerIndex] ?? LAYER_GAP_TD;
    y += height + lastGap;
  });

  return { boxes, layerOf: new Map(), width, height: y - lastGap + PADDING };
}

function layoutLr(
  layers: FlowNode[][],
  sizes: Map<string, { width: number; height: number }>,
  gaps: number[],
): Layout {
  const heights = layers.map((layer) =>
    layer.reduce((sum, node, index) => sum + (sizes.get(node.id)?.height ?? 0) + (index > 0 ? SIBLING_GAP : 0), 0),
  );
  const height = Math.max(...heights, 0) + PADDING * 2;
  const boxes = new Map<string, Box>();
  let x = PADDING;
  let lastGap = 0;

  layers.forEach((layer, layerIndex) => {
    let y = (height - heights[layerIndex]) / 2;
    let width = 0;
    for (const node of layer) {
      const size = sizes.get(node.id);
      if (size === undefined) {
        continue;
      }
      boxes.set(node.id, { node, x, y, width: size.width, height: size.height });
      y += size.height + SIBLING_GAP;
      width = Math.max(width, size.width);
    }
    lastGap = gaps[layerIndex] ?? LAYER_GAP_LR;
    x += width + lastGap;
  });

  return { boxes, layerOf: new Map(), width: x - lastGap + PADDING, height };
}

function layoutDiagram(diagram: FlowDiagram): Layout {
  const { layers, layerOf } = buildLayers(diagram.nodes, diagram.edges);
  const sizes = new Map<string, { width: number; height: number }>();
  for (const node of diagram.nodes) {
    sizes.set(node.id, nodeSize(node));
  }
  const base = diagram.direction === 'LR' ? LAYER_GAP_LR : LAYER_GAP_TD;
  const gaps = layerGaps(layers, layerOf, diagram.edges, base);
  const layout =
    diagram.direction === 'LR' ? layoutLr(layers, sizes, gaps) : layoutTd(layers, sizes, gaps);
  return { ...layout, layerOf };
}

function edgePorts(
  from: Box,
  to: Box,
  direction: FlowDirection,
): { x1: number; y1: number; x2: number; y2: number } {
  if (direction === 'TD') {
    if (Math.abs(to.y - from.y) < 1) {
      const [left, right] = from.x <= to.x ? [from, to] : [to, from];
      return {
        x1: left.x + left.width,
        y1: left.y + left.height / 2,
        x2: right.x,
        y2: right.y + right.height / 2,
      };
    }
    if (to.y > from.y) {
      return {
        x1: from.x + from.width / 2,
        y1: from.y + from.height,
        x2: to.x + to.width / 2,
        y2: to.y,
      };
    }
    return {
      x1: from.x + from.width / 2,
      y1: from.y,
      x2: to.x + to.width / 2,
      y2: to.y + to.height,
    };
  }

  if (Math.abs(to.x - from.x) < 1) {
    const [top, bottom] = from.y <= to.y ? [from, to] : [to, from];
    return {
      x1: top.x + top.width / 2,
      y1: top.y + top.height,
      x2: bottom.x + bottom.width / 2,
      y2: bottom.y,
    };
  }
  if (to.x > from.x) {
    return {
      x1: from.x + from.width,
      y1: from.y + from.height / 2,
      x2: to.x,
      y2: to.y + to.height / 2,
    };
  }
  return {
    x1: from.x,
    y1: from.y + from.height / 2,
    x2: to.x + to.width,
    y2: to.y + to.height / 2,
  };
}

function curveMidpoint(start: Point, control1: Point, control2: Point, end: Point): Point {
  return {
    x: (start.x + 3 * control1.x + 3 * control2.x + end.x) / 8,
    y: (start.y + 3 * control1.y + 3 * control2.y + end.y) / 8,
  };
}

function renderLabel(label: string, x: number, y: number): string {
  const width = labelBoxWidth(label);
  const rect = `<rect x="${clean(x - width / 2)}" y="${clean(y - LABEL_HEIGHT / 2)}" width="${clean(
    width,
  )}" height="${LABEL_HEIGHT}" rx="3" fill="var(--ax-bg)"/>`;
  const text = `<text x="${clean(x)}" y="${clean(y)}" dy="0.35em" text-anchor="middle" fill="currentColor" font-size="${LABEL_FONT_SIZE}">${escapeHtml(
    label,
  )}</text>`;
  return `${rect}${text}`;
}

function renderBackEdge(
  edge: FlowEdge,
  from: Box,
  to: Box,
  direction: FlowDirection,
): string {
  let start: Point;
  let end: Point;
  let control1: Point;
  let control2: Point;

  if (direction === 'TD') {
    start = { x: from.x + from.width, y: from.y + from.height / 2 };
    end = { x: to.x + to.width, y: to.y + to.height / 2 };
    const bulge = Math.max(start.x, end.x) + BACK_BULGE;
    control1 = { x: bulge, y: start.y };
    control2 = { x: bulge, y: end.y };
  } else {
    start = { x: from.x + from.width / 2, y: from.y };
    end = { x: to.x + to.width / 2, y: to.y };
    const bulge = Math.min(start.y, end.y) - BACK_BULGE;
    control1 = { x: start.x, y: bulge };
    control2 = { x: end.x, y: bulge };
  }

  const path = `<path d="M${clean(start.x)} ${clean(start.y)} C${clean(control1.x)} ${clean(control1.y)} ${clean(
    control2.x,
  )} ${clean(control2.y)} ${clean(end.x)} ${clean(end.y)}" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.5" marker-end="url(#ax-arrow)"/>`;
  if (edge.label === undefined) {
    return path;
  }

  const mid = curveMidpoint(start, control1, control2, end);
  return `${path}${renderLabel(edge.label, mid.x, mid.y)}`;
}

function renderEdge(
  edge: FlowEdge,
  from: Box,
  to: Box,
  direction: FlowDirection,
  back: boolean,
): string {
  if (back) {
    return renderBackEdge(edge, from, to, direction);
  }

  const ports = edgePorts(from, to, direction);
  const line = `<line x1="${clean(ports.x1)}" y1="${clean(ports.y1)}" x2="${clean(ports.x2)}" y2="${clean(
    ports.y2,
  )}" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.5" marker-end="url(#ax-arrow)"/>`;
  if (edge.label === undefined) {
    return line;
  }

  const midX = (ports.x1 + ports.x2) / 2;
  const midY = (ports.y1 + ports.y2) / 2;
  return `${line}${renderLabel(edge.label, midX, midY)}`;
}

function renderNode(box: Box): string {
  const { node, x, y, width, height } = box;
  const cx = x + width / 2;
  const cy = y + height / 2;
  let shape: string;

  if (node.shape === 'diamond') {
    const points = `${clean(cx)},${clean(y)} ${clean(x + width)},${clean(cy)} ${clean(cx)},${clean(
      y + height,
    )} ${clean(x)},${clean(cy)}`;
    shape = `<polygon points="${points}" fill="var(--ax-surface)" stroke="currentColor" stroke-opacity="0.6" stroke-width="1.5"/>`;
  } else {
    const rx = node.shape === 'rounded' ? 8 : 0;
    shape = `<rect x="${clean(x)}" y="${clean(y)}" width="${clean(width)}" height="${clean(
      height,
    )}" rx="${rx}" fill="var(--ax-surface)" stroke="currentColor" stroke-opacity="0.6" stroke-width="1.5"/>`;
  }

  const text = `<text x="${clean(cx)}" y="${clean(cy)}" dy="0.35em" text-anchor="middle" fill="currentColor" font-size="${FONT_SIZE}">${escapeHtml(
    node.label,
  )}</text>`;
  return `<g class="ax-node">${shape}${text}</g>`;
}

function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function renderSvg(diagram: FlowDiagram, direction: FlowDirection, variant: string): string {
  const layout = layoutDiagram({ ...diagram, direction });
  const edges = diagram.edges
    .map((edge) => {
      const from = layout.boxes.get(edge.from);
      const to = layout.boxes.get(edge.to);
      if (from === undefined || to === undefined) {
        return '';
      }
      const back = (layout.layerOf.get(edge.to) ?? 0) <= (layout.layerOf.get(edge.from) ?? 0);
      return renderEdge(edge, from, to, direction, back);
    })
    .join('');
  const nodes = diagram.nodes
    .map((node) => {
      const box = layout.boxes.get(node.id);
      return box === undefined ? '' : renderNode(box);
    })
    .join('');
  const width = Math.max(1, Math.round(layout.width));
  const height = Math.max(1, Math.round(layout.height));
  const defs = `<defs><marker id="ax-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z" fill="currentColor" opacity="0.6"/></marker></defs>`;
  const className = variant === '' ? 'ax-diagram' : `ax-diagram ${variant}`;
  // Each SVG needs its own marker id: a marker defined inside a hidden (display:none) SVG does not render elsewhere.
  const markerId = `ax-arrow-${direction.toLowerCase()}-${hashText(`${width}x${height}:${edges}`)}`;
  const body = `${defs}${edges}`.replaceAll('ax-arrow', markerId);

  return `<svg class="${className}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Flow diagram" style="--ax-diagram-width:${width}px">${body}${nodes}</svg>`;
}

export function renderDiagram(text: string): string {
  const diagram = parseFlow(text);
  if (!diagram) {
    return `<pre class="ax-code"><code>${escapeHtml(text)}</code></pre>`;
  }

  const variants =
    diagram.direction === 'LR'
      ? [renderSvg(diagram, 'LR', 'ax-diagram-lr'), renderSvg(diagram, 'TD', 'ax-diagram-td')]
      : [renderSvg(diagram, 'TD', '')];

  return `<div class="ax-diagram-wrap">${variants.join('')}</div>`;
}
