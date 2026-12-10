import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { languageNames } from '..';
import { allLocales, loadMessages, partFiles } from './messages';

const flatten = (node: unknown, prefix = '', out = new Map<string, string>()) => {
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      out.set(path, value);
    } else {
      flatten(value, path, out);
    }
  }
  return out;
};

const load = (locale: string) => flatten(loadMessages(locale));
const placeholders = (text: string) => (text.match(/\{[^}]*\}/g) ?? []).sort();

const english = load('en-US');
const others = allLocales().filter((locale) => locale !== 'en-US');

describe('语言包分片', () => {
  it('每种语言的分片文件一样多，顶层 key 在分片之间不重复', () => {
    const names = (locale: string) =>
      partFiles(locale).map((file) => /modules[\/]([^\/]+)[\/]i18n/.exec(file)?.[1] ?? 'core');
    const reference = names('en-US');
    for (const locale of allLocales()) {
      expect(names(locale)).toEqual(reference);
      const keys = partFiles(locale).flatMap((file) => Object.keys(JSON.parse(readFileSync(file, 'utf8'))));
      expect(keys.length).toBe(new Set(keys).size);
    }
  });

  it('语言选单里的名字和各语言的 languageName 一致', () => {
    for (const locale of allLocales()) {
      expect(languageNames[locale]).toBe(loadMessages(locale).languageName);
    }
  });
});

describe.each(others)('%s', (file) => {
  const messages = load(file);

  it('key 和英文一致，占位符一致', () => {
    expect([...messages.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [key, value] of english) {
      expect([key, ...placeholders(messages.get(key)!)]).toEqual([key, ...placeholders(value)]);
    }
  });

  it('已经翻译，不是英文副本', () => {
    // 缩写、专有名词、格式名允许和英文相同
    const same = [...english].filter(([key, value]) => messages.get(key) === value);
    expect(same.length / english.size).toBeLessThan(0.12);
  });
});
