import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importText } from '../src/import/text.js';
import { validate } from '../src/schema.js';

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('importText', () => {
  it('imports a Chinese memo with headings and lists', () => {
    const doc = importText(fixture('memo-zh.txt'));
    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('项目备忘');
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[0].heading).toBeUndefined();
    expect(doc.sections[0].blocks).toEqual([{ t: 'p', text: '本周完成登录模块的接口封装。' }]);
    expect(doc.sections[1].heading).toBe('下一步计划');
    expect(doc.sections[1].blocks).toEqual([
      { t: 'list', items: ['补充单元测试', '整理部署文档'] },
    ]);
  });

  it('imports an English memo with headings and lists', () => {
    const doc = importText(fixture('memo-en.txt'), { name: 'memo.txt' });
    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('Launch notes');
    expect(doc.sections.map((section) => section.heading)).toEqual([undefined, 'Open items']);
    expect(doc.sections[1].blocks).toEqual([
      { t: 'list', items: ['confirm the rollout window', 'publish the change log'] },
    ]);
  });

  it('keeps long first lines as content and uses the filename as title', () => {
    const long = 'This first line is intentionally long enough to remain body content rather than a title.';
    const doc = importText(`${long}\n\nMore text.`, { name: 'long-note.txt' });
    expect(doc.title).toBe('long-note');
    expect(doc.sections[0].blocks[0]).toEqual({ t: 'p', text: long });
  });

  it('treats numbered lines as ordered lists and avoids headings before terminal punctuation', () => {
    const doc = importText('Title\n\nQuestion?\n\n1. first\n2. second');
    expect(doc.sections[0].blocks).toEqual([
      { t: 'p', text: 'Question?' },
      { t: 'list', items: ['first', 'second'], ordered: true },
    ]);
  });
});
