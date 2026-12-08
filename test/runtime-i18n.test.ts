import { describe, expect, it } from 'vitest';
import { t } from '../src/runtime/i18n.js';
import type { TranslationKey } from '../src/runtime/i18n.js';

const KEYS: TranslationKey[] = [
  'view',
  'page',
  'deck',
  'theme',
  'shuffle',
  'light',
  'dark',
  'auto',
  'edit',
  'done',
  'save',
  'saved',
  'export',
  'markdown',
  'json',
  'print',
  'makeYourOwn',
  'undo',
  'redo',
  'moveUp',
  'moveDown',
  'layout',
  'delete',
  'deleted',
  'unsavedChanges',
  'slide',
  'notes',
  'close',
];

describe('t', () => {
  it('returns English by default and for non-Chinese languages', () => {
    expect(t('save')).toBe('Save');
    expect(t('save', 'en')).toBe('Save');
    expect(t('save', 'fr')).toBe('Save');
  });

  it('returns Chinese when the language starts with zh', () => {
    expect(t('save', 'zh')).toBe('保存');
    expect(t('save', 'zh-CN')).toBe('保存');
    expect(t('save', 'ZH-TW')).toBe('保存');
    expect(t('delete', 'zh-CN')).toBe('删除');
    expect(t('undo', 'zh-CN')).toBe('撤销');
  });

  it('has a non-empty translation for every key in both languages', () => {
    for (const key of KEYS) {
      expect(t(key, 'en').length).toBeGreaterThan(0);
      expect(t(key, 'zh-CN').length).toBeGreaterThan(0);
    }
  });
});
