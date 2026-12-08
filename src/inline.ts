const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const TOKEN = /\u0000(\d+)\u0000/g;

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

function protect(store: string[], html: string): string {
  const index = store.length;
  store.push(html);
  return `\u0000${index}\u0000`;
}

function restore(text: string, store: string[]): string {
  let result = text;
  for (let round = 0; round <= store.length; round += 1) {
    const next = result.replace(TOKEN, (_match, index: string) => store[Number(index)] ?? '');
    if (next === result) {
      break;
    }
    result = next;
  }
  return result;
}

function emphasize(text: string): string {
  return text
    .replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+?)\*/g, '<em>$1</em>');
}

function isSafeUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('#')
  );
}

export function inlineToHtml(value: string): string {
  const store: string[] = [];
  let text = escapeHtml(value);

  text = text.replace(/`([^`]*)`/g, (_match, code: string) => protect(store, `<code>${code}</code>`));

  text = text.replace(/\[([^\]]*)\]\(([^)]*)\)/g, (match, label: string, url: string) => {
    const href = url.trim();
    if (!isSafeUrl(href)) {
      return protect(store, match);
    }
    return protect(store, `<a href="${href}">${emphasize(label)}</a>`);
  });

  return restore(emphasize(text), store);
}

export function inlineToText(value: string): string {
  return value
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/\*\*([\s\S]+?)\*\*/g, '$1')
    .replace(/\*([^*]+?)\*/g, '$1');
}
