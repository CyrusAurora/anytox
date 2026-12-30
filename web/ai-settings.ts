export interface AiSettings {
  model: string;
  baseURL: string;
  apiKey: string;
  remember: boolean;
}

export const AI_SETTINGS_KEY = 'anytox.web.ai';

// Settings saved by older versions named a preset provider instead of a
// base URL. Keep the user's model and key, and surface that provider's
// endpoint as an editable base URL so nothing is silently lost.
const LEGACY_PROVIDER_BASE_URLS: Record<string, string> = {
  openrouter: 'https://openrouter.ai/api/v1',
  agnes: 'https://apihub.agnes-ai.com/v1',
};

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
    if (typeof record.apiKey !== 'string') {
      return null;
    }
    const storedBaseURL = typeof record.baseURL === 'string' ? record.baseURL : '';
    const legacyBaseURL =
      typeof record.provider === 'string'
        ? (LEGACY_PROVIDER_BASE_URLS[record.provider] ?? '')
        : '';
    return {
      model: typeof record.model === 'string' ? record.model : '',
      baseURL: storedBaseURL === '' ? legacyBaseURL : storedBaseURL,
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
