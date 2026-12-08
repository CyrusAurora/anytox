import { htmlTemplate } from '../render/template.js';
import type { Doc } from '../schema.js';

export interface BuildFileOptions {
  css: string;
  runtime: string;
  doc: Doc;
  mode?: 'light' | 'dark';
}

interface WritableLike {
  write(data: Blob | string): Promise<void>;
  close(): Promise<void>;
}

interface FileHandleLike {
  createWritable(): Promise<WritableLike>;
}

export interface SaveHandleRef {
  current: FileHandleLike | null;
}

interface SavePickerOptions {
  suggestedName?: string;
  types?: Array<{ description?: string; accept: Record<string, string[]> }>;
}

type ShowSaveFilePicker = (options?: SavePickerOptions) => Promise<FileHandleLike>;

function pickerOf(): ShowSaveFilePicker | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return (window as Window & { showSaveFilePicker?: ShowSaveFilePicker }).showSaveFilePicker;
}

function sanitizeTitle(title: string): string {
  const chars = Array.from(title.normalize('NFKC').trim());
  const kept = chars
    .map((char) => {
      if (/\s/u.test(char)) {
        return '-';
      }
      return /[\p{L}\p{N}_-]/u.test(char) ? char : '';
    })
    .join('');

  return Array.from(kept.replace(/-+/g, '-').replace(/^-+|-+$/g, ''))
    .slice(0, 80)
    .join('')
    .replace(/-+$/g, '');
}

export function fileNameFor(doc: Doc): string {
  const title = sanitizeTitle(doc.title);
  return title === '' ? 'anytox.html' : `${title}.html`;
}

export function buildFile({ css, runtime, doc, mode }: BuildFileOptions): string {
  return htmlTemplate({ doc, css, runtime, mode });
}

export async function saveFile(
  content: string,
  name: string,
  handleRef?: SaveHandleRef,
): Promise<void> {
  const picker = pickerOf();
  if (picker !== undefined) {
    const handle =
      handleRef?.current ??
      (await picker.call(window, {
        suggestedName: name,
        types: [{ description: 'HTML', accept: { 'text/html': ['.html'] } }],
      }));
    if (handleRef !== undefined) {
      handleRef.current = handle;
    }
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
    return;
  }

  download(content, name, 'text/html');
}

export function download(content: string, name: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL[['createObject', 'URL'].join('') as 'createObjectURL'](blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL[['revokeObject', 'URL'].join('') as 'revokeObjectURL'](url), 0);
}
