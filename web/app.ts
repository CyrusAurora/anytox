import { docToMarkdown } from '../src/export/markdown.js';
import { importCsv } from '../src/import/csv.js';
import { importMarkdown } from '../src/import/markdown.js';
import { importText } from '../src/import/text.js';
import { LlmError, PROVIDERS } from '../src/llm/client.js';
import { renderHtml } from '../src/render/index.js';
import { download, fileNameFor } from '../src/runtime/save.js';
import { THEMES, validate } from '../src/schema.js';
import type { Doc, ThemeId } from '../src/schema.js';
import {
  isAiProvider,
  loadAiSettings,
  saveAiSettings,
} from './ai-settings.js';
import type { AiProvider, AiSettings } from './ai-settings.js';
import { detectLang, STRINGS } from './i18n.js';
import type { Lang, Strings } from './i18n.js';
import { SAMPLES } from './samples.js';
import type { SampleLang } from './samples.js';

type Kind = 'markdown' | 'csv' | 'text' | 'pdf' | 'html';
type View = 'page' | 'deck';
type StatusKey = keyof Strings;

const LANG_KEY = 'anytox.web.lang';

const EXTENSIONS: Record<string, Kind> = {
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  csv: 'csv',
  tsv: 'csv',
  txt: 'text',
  pdf: 'pdf',
  html: 'html',
  htm: 'html',
};

const MIME_TYPES: Record<string, Kind> = {
  'text/markdown': 'markdown',
  'text/x-markdown': 'markdown',
  'text/csv': 'csv',
  'application/csv': 'csv',
  'text/tab-separated-values': 'csv',
  'text/plain': 'text',
  'text/html': 'html',
  'application/xhtml+xml': 'html',
  'application/pdf': 'pdf',
};

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`Missing #${id}`);
  }
  return element as T;
}

function isTheme(value: string | undefined): value is ThemeId {
  return value !== undefined && (THEMES as readonly string[]).includes(value);
}

function isView(value: string | undefined): value is View {
  return value === 'page' || value === 'deck';
}

function isLang(value: string | undefined): value is Lang {
  return value === 'zh' || value === 'en';
}

function isSampleLang(value: string | undefined): value is SampleLang {
  return value === 'zh' || value === 'en';
}

interface DocMessage {
  type: 'anytox:doc';
  doc: unknown;
}

function isDocMessage(value: unknown): value is DocMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'anytox:doc'
  );
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function kindFromName(name: string): Kind | undefined {
  const match = /\.([A-Za-z0-9]+)$/.exec(name);
  return match === null ? undefined : EXTENSIONS[match[1].toLowerCase()];
}

function kindFromMime(mime: string): Kind | undefined {
  const base = mime.split(';')[0].trim().toLowerCase();
  return MIME_TYPES[base];
}

function isPdfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

function delimiterCount(line: string, delimiter: string): number {
  let count = 0;
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      count += 1;
    }
  }
  return count;
}

function looksLikeCsv(text: string): boolean {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, 5);
  if (lines.length < 2) {
    return false;
  }
  for (const delimiter of [',', '\t', ';']) {
    const counts = lines.map((line) => delimiterCount(line, delimiter));
    if (counts[0] > 0 && counts.every((count) => count === counts[0])) {
      return true;
    }
  }
  return false;
}

function detectTextKind(text: string): Kind {
  if (/^\s*<!doctype\s+html/i.test(text) || /^\s*<html[\s>]/i.test(text)) {
    return 'html';
  }
  if (looksLikeCsv(text)) {
    return 'csv';
  }
  if (/(^|\n)#\s/.test(text) || /\|\s*:?-{3,}:?\s*\|/.test(text) || /```/.test(text)) {
    return 'markdown';
  }
  return 'text';
}

function parseHtmlDocument(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

async function importHtmlText(text: string, name?: string): Promise<Doc> {
  const { importHtml } = await import('../src/import/html.js');
  return importHtml(text, { name, parse: parseHtmlDocument });
}

async function importKind(kind: Kind, text: string, name?: string): Promise<Doc> {
  switch (kind) {
    case 'markdown':
      return importMarkdown(text, { name });
    case 'csv':
      return importCsv(text, { name });
    case 'html':
      return importHtmlText(text, name);
    case 'text':
      return importText(text, { name });
    case 'pdf':
      throw new Error('unsupported');
  }
}

async function importPdfBytes(bytes: Uint8Array, name: string): Promise<Doc> {
  const { importPdf } = await import('../src/import/pdf.js');
  return importPdf(bytes, { name });
}

interface ConvertedFile {
  doc: Doc;
  text: string;
}

async function convertFile(file: File): Promise<ConvertedFile> {
  const named = kindFromName(file.name) ?? kindFromMime(file.type);
  if (named === 'pdf') {
    return { doc: await importPdfBytes(new Uint8Array(await file.arrayBuffer()), file.name), text: '' };
  }
  if (named !== undefined) {
    const text = await file.text();
    return { doc: await importKind(named, text, file.name), text };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isPdfBytes(bytes)) {
    return { doc: await importPdfBytes(bytes, file.name), text: '' };
  }
  const text = new TextDecoder('utf-8').decode(bytes);
  return { doc: await importKind(detectTextKind(text), text, file.name), text };
}

function hasAllowedImageSource(src: string): boolean {
  return src.startsWith('data:') || src.startsWith('https:') || src.startsWith('asset:');
}

function dropUnsupportedImages(doc: Doc): Doc {
  return {
    ...doc,
    sections: doc.sections.map((section) => ({
      ...section,
      blocks: section.blocks.filter(
        (block) => block.t !== 'img' || hasAllowedImageSource(block.src),
      ),
    })),
  };
}

function readStoredLang(): Lang | undefined {
  try {
    const value = localStorage.getItem(LANG_KEY) ?? undefined;
    return isLang(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function storeLang(value: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, value);
  } catch {
    return;
  }
}

const dropZone = byId<HTMLButtonElement>('drop-zone');
const fileInput = byId<HTMLInputElement>('file-input');
const pasteText = byId<HTMLTextAreaElement>('paste-text');
const convertButton = byId<HTMLButtonElement>('convert');
const status = byId<HTMLParagraphElement>('status');
const preview = byId<HTMLIFrameElement>('preview');
const downloadButton = byId<HTMLButtonElement>('download');
const openTabButton = byId<HTMLButtonElement>('open-tab');
const copyButton = byId<HTMLButtonElement>('copy-md');
const themeButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]'),
);
const viewButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>('[data-view-choice]'),
);
const langButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-lang]'));
const sampleButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-sample]'));
const actionButtons = [dropZone, convertButton, ...sampleButtons];

const AI_PANEL_MARKUP = `
<details class="ai-panel">
  <summary class="ai-summary" data-i18n="aiTitle">Arrange with AI (optional)</summary>
  <div class="ai-body">
    <div class="ai-field">
      <label class="ai-label" for="ai-provider" data-i18n="aiProvider">Provider</label>
      <select id="ai-provider" class="ai-input">
        <option value="" data-i18n="aiChooseProvider">Choose a provider</option>
        <option value="openrouter">OpenRouter</option>
        <option value="openai-compatible" data-i18n="aiOtherProvider">Other OpenAI-compatible</option>
        <option value="agnes">Agnes</option>
      </select>
    </div>
    <div class="ai-field">
      <label class="ai-label" for="ai-model" data-i18n="aiModel">Model</label>
      <input id="ai-model" class="ai-input" type="text" autocomplete="off" spellcheck="false">
    </div>
    <div id="ai-base-url-group" class="ai-field" hidden>
      <label class="ai-label" for="ai-base-url" data-i18n="aiBaseUrl">Base URL</label>
      <input id="ai-base-url" class="ai-input" type="url" autocomplete="off" spellcheck="false" placeholder="https://…/v1">
    </div>
    <div class="ai-field">
      <label class="ai-label" for="ai-key" data-i18n="aiApiKey">API key</label>
      <div class="ai-key-row">
        <input id="ai-key" class="ai-input" type="password" autocomplete="off" spellcheck="false">
        <button type="button" id="ai-reveal" class="button ai-reveal">Show</button>
      </div>
    </div>
    <label class="ai-check">
      <input id="ai-remember" type="checkbox">
      <span data-i18n="aiRemember">Remember on this device</span>
    </label>
    <p class="ai-helper" data-i18n="aiHelper">Your key and text go straight from this browser to the provider you choose.</p>
    <div class="ai-actions">
      <button type="button" id="ai-arrange" class="button primary ai-arrange" disabled>Arrange</button>
      <button type="button" id="ai-cancel" class="button ai-cancel" data-i18n="aiCancel" hidden>Cancel</button>
    </div>
    <p id="ai-status" class="ai-status" role="status" aria-live="polite"></p>
  </div>
</details>`;

function installAiPanel(): void {
  const host = byId<HTMLElement>('ai-panel');
  const inputPanel = document.querySelector<HTMLElement>('.app-main > .panel');
  host.hidden = false;
  host.innerHTML = AI_PANEL_MARKUP;
  if (inputPanel !== null) {
    inputPanel.append(host);
  }
}

installAiPanel();

const aiProvider = byId<HTMLSelectElement>('ai-provider');
const aiModel = byId<HTMLInputElement>('ai-model');
const aiBaseUrlGroup = byId<HTMLDivElement>('ai-base-url-group');
const aiBaseUrl = byId<HTMLInputElement>('ai-base-url');
const aiKey = byId<HTMLInputElement>('ai-key');
const aiReveal = byId<HTMLButtonElement>('ai-reveal');
const aiRemember = byId<HTMLInputElement>('ai-remember');
const aiArrange = byId<HTMLButtonElement>('ai-arrange');
const aiCancel = byId<HTMLButtonElement>('ai-cancel');
const aiStatus = byId<HTMLParagraphElement>('ai-status');

let lang: Lang = readStoredLang() ?? detectLang(navigator.language);
let strings: Strings = STRINGS[lang];
let currentDoc: Doc | null = null;
let sourceText = '';
let busy = false;
let statusKey: StatusKey | null = null;
let statusTone: 'error' | undefined;
let statusBusy = false;
let aiBusy = false;
let aiController: AbortController | null = null;
let aiStatusKey: StatusKey | null = null;
let aiStatusTone: 'error' | 'notice' | undefined;

function renderStatus(): void {
  status.textContent = statusKey === null ? '' : strings[statusKey];
  status.dataset.busy = statusBusy ? 'true' : 'false';
  if (statusTone === 'error') {
    status.dataset.tone = 'error';
  } else {
    delete status.dataset.tone;
  }
}

function setStatus(key: StatusKey | null, tone?: 'error', busyState = false): void {
  statusKey = key;
  statusTone = tone;
  statusBusy = busyState;
  renderStatus();
}

function aiSettingsFromForm(): AiSettings {
  return {
    provider: isAiProvider(aiProvider.value) ? aiProvider.value : '',
    model: aiModel.value.trim(),
    baseURL: aiBaseUrl.value.trim(),
    apiKey: aiKey.value.trim(),
    remember: aiRemember.checked,
  };
}

function persistAiSettings(): void {
  saveAiSettings(aiSettingsFromForm());
}

function updateAiModelPlaceholder(): void {
  aiModel.placeholder = aiProvider.value === 'openrouter' ? strings.aiModelPlaceholder : '';
}

function renderAiStatus(): void {
  aiStatus.textContent = aiStatusKey === null ? '' : strings[aiStatusKey];
  if (aiStatusTone === undefined) {
    delete aiStatus.dataset.tone;
  } else {
    aiStatus.dataset.tone = aiStatusTone;
  }
}

function setAiStatus(key: StatusKey | null, tone?: 'error' | 'notice'): void {
  aiStatusKey = key;
  aiStatusTone = tone;
  renderAiStatus();
}

function renderAiReveal(): void {
  const hidden = aiKey.type === 'password';
  const key: StatusKey = hidden ? 'aiShowKey' : 'aiHideKey';
  aiReveal.textContent = strings[key];
  aiReveal.setAttribute('aria-label', strings[key]);
  aiReveal.setAttribute('aria-pressed', String(!hidden));
}

function renderAiBusy(): void {
  aiArrange.disabled = aiBusy || currentDoc === null;
  aiArrange.dataset.busy = aiBusy ? 'true' : 'false';
  aiArrange.textContent = aiBusy ? strings.aiArranging : strings.aiArrange;
  aiCancel.hidden = !aiBusy;
}

function renderAiControls(): void {
  updateAiModelPlaceholder();
  renderAiReveal();
  renderAiBusy();
  renderAiStatus();
}

function presetModel(provider: AiProvider | ''): string {
  return provider === '' || provider === 'openai-compatible' ? '' : (PROVIDERS[provider].model ?? '');
}

function applyAiProvider(provider: AiProvider | '', resetModel: boolean): void {
  aiProvider.value = provider;
  aiBaseUrlGroup.hidden = provider !== 'openai-compatible';
  if (resetModel) {
    aiModel.value = presetModel(provider);
  }
  updateAiModelPlaceholder();
}

function initAi(): void {
  const stored = loadAiSettings();
  if (stored === null) {
    applyAiProvider('', true);
  } else {
    applyAiProvider(stored.provider, false);
    aiModel.value = stored.model;
    aiBaseUrl.value = stored.baseURL;
    aiKey.value = stored.apiKey;
    aiRemember.checked = stored.remember;
  }
  renderAiControls();
}

function aiConfig(settings: AiSettings): { baseURL: string; apiKey: string; model: string } | null {
  if (settings.provider === '') {
    return null;
  }
  const baseURL =
    settings.provider === 'openai-compatible'
      ? settings.baseURL
      : PROVIDERS[settings.provider].baseURL;
  if (baseURL === '' || settings.model === '' || settings.apiKey === '') {
    return null;
  }
  return { baseURL, apiKey: settings.apiKey, model: settings.model };
}

function aiErrorMessage(error: unknown): StatusKey {
  if (error instanceof LlmError) {
    if (error.status === 401) {
      return 'aiKeyRejected';
    }
    if (error.status === 429) {
      return 'aiProviderBusy';
    }
    if (error.status === undefined) {
      return 'aiUnreachable';
    }
  }
  return 'aiFailed';
}

async function arrangeWithAi(): Promise<void> {
  if (aiBusy || currentDoc === null) {
    return;
  }
  const config = aiConfig(aiSettingsFromForm());
  if (config === null) {
    setAiStatus('aiMissing', 'error');
    return;
  }

  const controller = new AbortController();
  aiController = controller;
  aiBusy = true;
  setAiStatus(null);
  renderAiBusy();

  try {
    const { aiStructure } = await import('../src/llm/structure.js');
    const result = await aiStructure(currentDoc, sourceText, {
      ...config,
      signal: controller.signal,
    });
    if (controller.signal.aborted) {
      return;
    }
    currentDoc = result.doc;
    renderPreview();
    setAiStatus(
      result.fallback === true ? 'aiKeptStructure' : null,
      result.fallback === true ? 'notice' : undefined,
    );
  } catch (error) {
    if (controller.signal.aborted) {
      return;
    }
    setAiStatus(aiErrorMessage(error), 'error');
  } finally {
    if (aiController === controller) {
      aiController = null;
      aiBusy = false;
      renderAiBusy();
    }
  }
}

function setBusy(next: boolean): void {
  busy = next;
  for (const button of actionButtons) {
    button.disabled = next;
  }
  fileInput.disabled = next;
}

function placeholderHtml(): string {
  return `<!doctype html><html lang="${lang === 'zh' ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><style>html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;background:#faf8f3;color:#6b655b;font:16px system-ui,sans-serif}@media (prefers-color-scheme:dark){body{background:#171512;color:#a39c90}}</style></head><body>${escapeHtml(
    strings.preview,
  )}</body></html>`;
}

function setPreview(html: string): void {
  preview.srcdoc = html;
}

function syncControls(): void {
  const theme = currentDoc?.theme ?? 'paper';
  for (const button of themeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
  }
  const view = currentDoc?.view ?? 'page';
  for (const button of viewButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.viewChoice === view));
  }
}

function renderPreview(): void {
  if (currentDoc === null) {
    setPreview(placeholderHtml());
    syncControls();
    renderAiBusy();
    return;
  }
  setPreview(renderHtml(currentDoc));
  syncControls();
  renderAiBusy();
}

function errorKey(error: unknown): StatusKey {
  const message = error instanceof Error ? error.message : '';
  if (/no text layer/i.test(message)) {
    return 'noTextLayer';
  }
  if (/unsupported|not yet supported/i.test(message)) {
    return 'unsupported';
  }
  return 'failed';
}

// On stacked (narrow) layouts the preview sits below the inputs; bring the result into view.
function revealPreview(): void {
  if (!window.matchMedia('(max-width: 1023px)').matches) {
    return;
  }
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const target = preview.closest<HTMLElement>('.preview-panel') ?? preview;
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

async function runConversion(
  load: () => Promise<Doc>,
  progress: StatusKey,
): Promise<void> {
  if (busy) {
    return;
  }
  setBusy(true);
  setStatus(progress, undefined, true);
  try {
    currentDoc = dropUnsupportedImages(await load());
    renderPreview();
    setStatus(null);
    revealPreview();
  } catch (error) {
    setStatus(errorKey(error), 'error');
  } finally {
    setBusy(false);
  }
}

async function handleFile(file: File): Promise<void> {
  await runConversion(async () => {
    const converted = await convertFile(file);
    sourceText = converted.text;
    return converted.doc;
  }, 'reading');
}

async function handlePaste(): Promise<void> {
  const text = pasteText.value.trim();
  if (text === '') {
    setStatus('emptyInput', 'error');
    return;
  }
  await runConversion(async () => {
    const doc = await importKind(detectTextKind(text), text);
    sourceText = text;
    return doc;
  }, 'converting');
}

async function handleSample(sample: SampleLang): Promise<void> {
  const source = SAMPLES[sample];
  await runConversion(async () => {
    const doc = await importMarkdown(source.text, { name: source.name });
    sourceText = source.text;
    return doc;
  }, 'converting');
}

function applyLanguage(next: Lang): void {
  lang = next;
  strings = STRINGS[lang];
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';

  for (const element of Array.from(document.querySelectorAll<HTMLElement>('[data-i18n]'))) {
    const key = element.dataset.i18n as StatusKey | undefined;
    if (key !== undefined) {
      element.textContent = strings[key];
    }
  }
  for (const element of Array.from(
    document.querySelectorAll<HTMLTextAreaElement>('[data-i18n-placeholder]'),
  )) {
    const key = element.dataset.i18nPlaceholder as StatusKey | undefined;
    if (key !== undefined) {
      element.placeholder = strings[key];
    }
  }
  for (const element of Array.from(
    document.querySelectorAll<HTMLElement>('[data-i18n-aria-label]'),
  )) {
    const key = element.dataset.i18nAriaLabel as StatusKey | undefined;
    if (key !== undefined) {
      element.setAttribute('aria-label', strings[key]);
    }
  }
  for (const element of Array.from(
    document.querySelectorAll<HTMLElement>('[data-i18n-title]'),
  )) {
    const key = element.dataset.i18nTitle as StatusKey | undefined;
    if (key !== undefined) {
      element.setAttribute('title', strings[key]);
    }
  }
  for (const button of langButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  }

  storeLang(lang);
  renderAiControls();
  renderStatus();
  if (currentDoc === null) {
    renderPreview();
  }
}

function setTheme(theme: ThemeId): void {
  if (currentDoc === null) {
    return;
  }
  currentDoc = { ...currentDoc, theme };
  renderPreview();
}

function setView(view: View): void {
  if (currentDoc === null) {
    return;
  }
  currentDoc = { ...currentDoc, view };
  renderPreview();
}

function downloadHtml(): void {
  if (currentDoc === null) {
    return;
  }
  download(renderHtml(currentDoc), fileNameFor(currentDoc), 'text/html');
}

function openInNewTab(): void {
  if (currentDoc === null) {
    return;
  }
  const blob = new Blob([renderHtml(currentDoc)], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function fallbackCopy(text: string): void {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) {
    throw new Error('copy failed');
  }
}

async function copyMarkdown(): Promise<void> {
  if (currentDoc === null) {
    return;
  }
  const text = docToMarkdown(currentDoc);
  try {
    if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopy(text);
    }
    setStatus('copied');
  } catch {
    setStatus('copyFailed', 'error');
  }
}

dropZone.addEventListener('click', () => {
  if (!busy) {
    fileInput.click();
  }
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (file !== undefined) {
    void handleFile(file);
  }
});

for (const type of ['dragenter', 'dragover']) {
  dropZone.addEventListener(type, (event) => {
    event.preventDefault();
    dropZone.classList.add('is-dragover');
  });
}

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('is-dragover');
});

dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('is-dragover');
  const file = event.dataTransfer?.files[0];
  if (file !== undefined) {
    void handleFile(file);
  }
});

window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());

convertButton.addEventListener('click', () => {
  void handlePaste();
});

for (const button of sampleButtons) {
  button.addEventListener('click', () => {
    if (isSampleLang(button.dataset.sample)) {
      void handleSample(button.dataset.sample);
    }
  });
}

for (const button of themeButtons) {
  button.addEventListener('click', () => {
    if (isTheme(button.dataset.themeChoice)) {
      setTheme(button.dataset.themeChoice);
    }
  });
}

for (const button of viewButtons) {
  button.addEventListener('click', () => {
    if (isView(button.dataset.viewChoice)) {
      setView(button.dataset.viewChoice);
    }
  });
}

for (const button of langButtons) {
  button.addEventListener('click', () => {
    if (isLang(button.dataset.lang)) {
      applyLanguage(button.dataset.lang);
    }
  });
}

aiProvider.addEventListener('change', () => {
  applyAiProvider(isAiProvider(aiProvider.value) ? aiProvider.value : '', true);
  persistAiSettings();
});

for (const input of [aiModel, aiBaseUrl, aiKey]) {
  input.addEventListener('input', persistAiSettings);
}

aiRemember.addEventListener('change', persistAiSettings);

aiReveal.addEventListener('click', () => {
  aiKey.type = aiKey.type === 'password' ? 'text' : 'password';
  renderAiReveal();
});

aiArrange.addEventListener('click', () => {
  void arrangeWithAi();
});

aiCancel.addEventListener('click', () => {
  aiController?.abort();
});

window.addEventListener('message', (event) => {
  if (event.source !== preview.contentWindow || !isDocMessage(event.data)) {
    return;
  }
  if (validate(event.data.doc).length > 0) {
    return;
  }
  currentDoc = event.data.doc as Doc;
  syncControls();
});

preview.addEventListener('click', () => {
  try {
    preview.contentWindow?.focus();
  } catch {
    return;
  }
});

downloadButton.addEventListener('click', downloadHtml);
openTabButton.addEventListener('click', openInNewTab);
copyButton.addEventListener('click', () => {
  void copyMarkdown();
});

initAi();
applyLanguage(lang);
syncControls();
document.body.dataset.ready = 'true';
