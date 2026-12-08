import { THEMES } from '../schema.js';
import type { ThemeId } from '../schema.js';

const FONT_SANS =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

const FONT_SERIF =
  '"Iowan Old Style", "Charter", "Georgia", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif';

const FONT_MONO =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

type Chart = [string, string, string, string, string, string];

export interface Tokens {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  line: string;
  accent: string;
  accentText: string;
  accent2?: string;
  chart: Chart;
  useOwnChartColors?: boolean;
  fontBody: string;
  fontHead: string;
  radius: string;
  headWeight: string;
  headTracking: string;
}

export interface ThemeTokens {
  light: Tokens;
  dark: Tokens;
}

const CHART_LIGHT: Chart = ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#e69f00', '#56b4e9'];
const CHART_DARK: Chart = ['#56b4e9', '#ff8c5a', '#3fbf8f', '#f091b4', '#ffc24b', '#c792ea'];

const PAPER_LIGHT: Tokens = {
  bg: '#faf8f3',
  surface: '#ffffff',
  text: '#1d1b17',
  muted: '#6b655b',
  line: '#e6e1d6',
  accent: '#b4442c',
  accentText: '#ffffff',
  chart: CHART_LIGHT,
  fontBody: FONT_SANS,
  fontHead: FONT_SERIF,
  radius: '6px',
  headWeight: '600',
  headTracking: '-0.01em',
};

const PAPER_DARK: Tokens = {
  bg: '#171512',
  surface: '#201d19',
  text: '#ede8df',
  muted: '#a39c90',
  line: '#34302a',
  accent: '#e2775c',
  accentText: '#171512',
  chart: CHART_DARK,
  fontBody: FONT_SANS,
  fontHead: FONT_SERIF,
  radius: '6px',
  headWeight: '600',
  headTracking: '-0.01em',
};

const INK_LIGHT: Tokens = {
  bg: '#f6f7f9',
  surface: '#ffffff',
  text: '#0d0f12',
  muted: '#5b6470',
  line: '#e2e5ea',
  accent: '#2563eb',
  accentText: '#ffffff',
  chart: CHART_LIGHT,
  fontBody: FONT_SANS,
  fontHead: FONT_SANS,
  radius: '10px',
  headWeight: '650',
  headTracking: '-0.02em',
};

const INK_DARK: Tokens = {
  bg: '#0d0f12',
  surface: '#15181d',
  text: '#e8eaed',
  muted: '#9aa1ab',
  line: '#262b33',
  accent: '#4d8dff',
  accentText: '#0d0f12',
  chart: CHART_DARK,
  fontBody: FONT_SANS,
  fontHead: FONT_SANS,
  radius: '10px',
  headWeight: '650',
  headTracking: '-0.02em',
};

const STUDIO_LIGHT: Tokens = {
  bg: '#fffdf7',
  surface: '#ffffff',
  text: '#111111',
  muted: '#555555',
  line: '#111111',
  accent: '#ff5a1f',
  accentText: '#111111',
  accent2: '#2f6bff',
  chart: CHART_LIGHT,
  fontBody: FONT_SANS,
  fontHead: FONT_SANS,
  radius: '0px',
  headWeight: '800',
  headTracking: '-0.03em',
};

const STUDIO_DARK: Tokens = {
  bg: '#111111',
  surface: '#1b1b1b',
  text: '#fafafa',
  muted: '#b5b5b5',
  line: '#fafafa',
  accent: '#ff7a45',
  accentText: '#111111',
  accent2: '#6b95ff',
  chart: CHART_DARK,
  fontBody: FONT_SANS,
  fontHead: FONT_SANS,
  radius: '0px',
  headWeight: '800',
  headTracking: '-0.03em',
};

const SAGE_LIGHT: Tokens = {
  bg: '#f5f7f2',
  surface: '#ffffff',
  text: '#1b231d',
  muted: '#5c6b60',
  line: '#dde5dc',
  accent: '#2f7d5b',
  accentText: '#ffffff',
  chart: CHART_LIGHT,
  fontBody: FONT_SANS,
  fontHead: FONT_SANS,
  radius: '14px',
  headWeight: '600',
  headTracking: '-0.01em',
};

const SAGE_DARK: Tokens = {
  bg: '#121713',
  surface: '#1a211c',
  text: '#e4ebe5',
  muted: '#98a89c',
  line: '#2a352d',
  accent: '#5fbf8f',
  accentText: '#121713',
  chart: CHART_DARK,
  fontBody: FONT_SANS,
  fontHead: FONT_SANS,
  radius: '14px',
  headWeight: '600',
  headTracking: '-0.01em',
};

const MONO_CHART_LIGHT: Chart = ['#e10600', '#111111', '#555555', '#888888', '#b3b3b3', '#d0d0d0'];
const MONO_CHART_DARK: Chart = ['#ff4d40', '#f2f2f2', '#bdbdbd', '#8a8a8a', '#5e5e5e', '#3d3d3d'];

const MONO_LIGHT: Tokens = {
  bg: '#ffffff',
  surface: '#ffffff',
  text: '#111111',
  muted: '#666666',
  line: '#d9d9d9',
  accent: '#111111',
  accentText: '#ffffff',
  accent2: '#e10600',
  chart: MONO_CHART_LIGHT,
  useOwnChartColors: true,
  fontBody: FONT_SANS,
  fontHead: FONT_SANS,
  radius: '0px',
  headWeight: '700',
  headTracking: '-0.02em',
};

const MONO_DARK: Tokens = {
  bg: '#0b0b0b',
  surface: '#121212',
  text: '#f2f2f2',
  muted: '#9a9a9a',
  line: '#2e2e2e',
  accent: '#f2f2f2',
  accentText: '#0b0b0b',
  accent2: '#ff4d40',
  chart: MONO_CHART_DARK,
  useOwnChartColors: true,
  fontBody: FONT_SANS,
  fontHead: FONT_SANS,
  radius: '0px',
  headWeight: '700',
  headTracking: '-0.02em',
};

const DUSK_LIGHT: Tokens = {
  bg: '#f7f5fb',
  surface: '#ffffff',
  text: '#17142a',
  muted: '#625d7a',
  line: '#e3dff0',
  accent: '#6246ea',
  accentText: '#ffffff',
  chart: CHART_LIGHT,
  fontBody: FONT_SANS,
  fontHead: FONT_SERIF,
  radius: '12px',
  headWeight: '600',
  headTracking: '-0.015em',
};

const DUSK_DARK: Tokens = {
  bg: '#0f0d1a',
  surface: '#181528',
  text: '#ece9f7',
  muted: '#a19bbd',
  line: '#2a2640',
  accent: '#9d8cff',
  accentText: '#0f0d1a',
  chart: CHART_DARK,
  fontBody: FONT_SANS,
  fontHead: FONT_SERIF,
  radius: '12px',
  headWeight: '600',
  headTracking: '-0.015em',
};

export const THEME_TOKENS: Record<ThemeId, ThemeTokens> = {
  paper: { light: PAPER_LIGHT, dark: PAPER_DARK },
  ink: { light: INK_LIGHT, dark: INK_DARK },
  studio: { light: STUDIO_LIGHT, dark: STUDIO_DARK },
  sage: { light: SAGE_LIGHT, dark: SAGE_DARK },
  mono: { light: MONO_LIGHT, dark: MONO_DARK },
  dusk: { light: DUSK_LIGHT, dark: DUSK_DARK },
};

function declarations(tokens: Tokens): string {
  const parts = [
    `--ax-bg:${tokens.bg}`,
    `--ax-surface:${tokens.surface}`,
    `--ax-text:${tokens.text}`,
    `--ax-muted:${tokens.muted}`,
    `--ax-line:${tokens.line}`,
    `--ax-accent:${tokens.accent}`,
    `--ax-accent-text:${tokens.accentText}`,
  ];
  if (tokens.accent2 !== undefined) {
    parts.push(`--ax-accent-2:${tokens.accent2}`);
  }
  const first = tokens.useOwnChartColors === true ? tokens.chart[0] : tokens.accent;
  for (let i = 0; i < tokens.chart.length; i += 1) {
    parts.push(`--ax-c${i + 1}:${i === 0 ? first : tokens.chart[i]}`);
  }
  parts.push(
    `--ax-font-body:${tokens.fontBody}`,
    `--ax-font-head:${tokens.fontHead}`,
    `--ax-font-mono:${FONT_MONO}`,
    `--ax-radius:${tokens.radius}`,
    `--ax-head-weight:${tokens.headWeight}`,
    `--ax-head-tracking:${tokens.headTracking}`,
  );
  return parts.join(';');
}

function themeRules(id: ThemeId, light: Tokens, dark: Tokens): string {
  const lightBody = declarations(light);
  const darkBody = declarations(dark);
  return (
    `[data-theme="${id}"]{${lightBody}}` +
    `@media (prefers-color-scheme: dark){[data-theme="${id}"]:not([data-mode=light]){${darkBody}}}` +
    `[data-theme="${id}"][data-mode=dark]{${darkBody}}`
  );
}

export const THEME_CSS = THEMES.map((id) =>
  themeRules(id, THEME_TOKENS[id].light, THEME_TOKENS[id].dark),
).join('');
