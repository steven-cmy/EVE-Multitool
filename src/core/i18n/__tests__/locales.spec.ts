import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'src/core/i18n');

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

const load = (file: string) => flatten(JSON.parse(readFileSync(join(dir, file), 'utf8')));
const placeholders = (text: string) => (text.match(/\{[^}]*\}/g) ?? []).sort();

const english = load('en-US.json');
const others = readdirSync(dir).filter((file) => file.endsWith('.json') && file !== 'en-US.json');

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
