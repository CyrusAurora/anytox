// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import {
  AI_SETTINGS_KEY,
  clearAiSettings,
  loadAiSettings,
  saveAiSettings,
} from '../web/ai-settings.js';
import type { AiSettings } from '../web/ai-settings.js';

const settings: AiSettings = {
  provider: 'openrouter',
  model: 'some/model',
  baseURL: '',
  apiKey: 'sk-test',
  remember: false,
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('AI settings storage', () => {
  it('uses sessionStorage when the key is not remembered', () => {
    saveAiSettings(settings);

    expect(loadAiSettings()).toEqual(settings);
    expect(sessionStorage.length).toBe(1);
    expect(localStorage.length).toBe(0);
  });

  it('uses localStorage when the key is remembered', () => {
    const remembered = { ...settings, remember: true };
    saveAiSettings(remembered);

    expect(loadAiSettings()).toEqual(remembered);
    expect(localStorage.length).toBe(1);
    expect(sessionStorage.length).toBe(0);
  });

  it('moves settings when the remember choice changes', () => {
    saveAiSettings(settings);
    const remembered = { ...settings, remember: true };
    saveAiSettings(remembered);

    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(1);
    expect(loadAiSettings()).toEqual(remembered);

    saveAiSettings(settings);

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(1);
    expect(loadAiSettings()).toEqual(settings);
  });

  it('clears both stores', () => {
    saveAiSettings(settings);
    saveAiSettings({ ...settings, remember: true });

    clearAiSettings();

    expect(loadAiSettings()).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('keeps settings saved before a provider was chosen', () => {
    const unset = { ...settings, provider: '' as const, model: '' };
    saveAiSettings(unset);

    expect(loadAiSettings()).toEqual(unset);
  });

  it('ignores malformed or incomplete stored data', () => {
    localStorage.setItem(AI_SETTINGS_KEY, '{nope');
    expect(loadAiSettings()).toBeNull();

    localStorage.setItem(
      AI_SETTINGS_KEY,
      JSON.stringify({ provider: 'unknown', apiKey: 'sk-test' }),
    );
    expect(loadAiSettings()).toBeNull();
  });
});
