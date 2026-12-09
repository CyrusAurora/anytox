export type AiProvider = 'openrouter' | 'openai-compatible' | 'agnes';

export interface AiSettings {
  provider: AiProvider | '';
  model: string;
  baseURL: string;
  apiKey: string;
  remember: boolean;
}

export const AI_SETTINGS_KEY = 'anytox.web.ai';

export function isAiProvider(value: unknown): value is AiProvider {
  return value === 'agnes' || value === 'openrouter' || value === 'openai-compatible';
}

function parse(value: string | null): AiSettings | null {
  if (value === null) {
    return null;
  }
  try {
    const data = JSON.parse(value) as unknown;
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      return null;
    }
    const record = data as Record<string, unknown>;
    const provider = record.provider === '' ? '' : record.provider;
    if ((provider !== '' && !isAiProvider(provider)) || typeof record.apiKey !== 'string') {
      return null;
    }
    return {
      provider,
      model: typeof record.model === 'string' ? record.model : '',
      baseURL: typeof record.baseURL === 'string' ? record.baseURL : '',
      apiKey: record.apiKey,
      remember: record.remember === true,
    };
  } catch {
    return null;
  }
}

function read(storage: Storage): AiSettings | null {
  try {
    return parse(storage.getItem(AI_SETTINGS_KEY));
  } catch {
    return null;
  }
}

function remove(storage: Storage): void {
  try {
    storage.removeItem(AI_SETTINGS_KEY);
  } catch {
    return;
  }
}

export function loadAiSettings(): AiSettings | null {
  return read(localStorage) ?? read(sessionStorage);
}

export function saveAiSettings(settings: AiSettings): void {
  const target = settings.remember ? localStorage : sessionStorage;
  const other = settings.remember ? sessionStorage : localStorage;
  try {
    target.setItem(AI_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    return;
  }
  remove(other);
}

export function clearAiSettings(): void {
  remove(localStorage);
  remove(sessionStorage);
}
