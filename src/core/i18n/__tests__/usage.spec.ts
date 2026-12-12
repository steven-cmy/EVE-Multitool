import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMessages } from './messages';

const en = loadMessages('en-US');

const source = (dir: string): string =>
  readdirSync(dir, { withFileTypes: true })
    .map((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return entry.name === '__tests__' || entry.name === 'i18n' ? '' : source(path);
      }
      return /\.(vue|ts)$/.test(entry.name) ? readFileSync(path, 'utf8') : '';
    })
    .join('\n');

const lookup = (key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);

const code = source(join(process.cwd(), 'src'));

describe('i18n 用到的 key', () => {
  it('代码里写死的 key 都有翻译', () => {
    const used = [
      ...code.matchAll(/(?<![\w.])(?:\$t|t|i18n(?:\.global)?\.t)\(\s*'([\w-]+(?:\.[\w-]+)+)'/g),
    ].map((match) => match[1]!);
    expect(used.length).toBeGreaterThan(100);
    expect(used.filter((key) => typeof lookup(key) !== 'string')).toEqual([]);
  });

  it('引擎的每种校验规则和资源都有翻译', () => {
    const types = readFileSync(
      join(process.cwd(), 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine.d.ts'),
      'utf8',
    );
    const rule = /export type Rule = (.*);/.exec(types)![1]!;
    const rules = [...rule.matchAll(/type: "(\w+)"/g)].map((match) => match[1]!);
    const resources = [.../export type Resource = (.*);/.exec(types)![1]!.matchAll(/"(\w+)"/g)].map(
      (match) => match[1]!,
    );
    expect(rules.length).toBeGreaterThan(10);
    expect(
      [
        ...rules.map((key) => `fitting.editor.rules.${key}`),
        ...resources.map((key) => `fitting.editor.resources.${key}`),
      ].filter((key) => typeof lookup(key) !== 'string'),
    ).toEqual([]);
  });

  it('装配历史的每个动作名都有翻译', () => {
    const dir = join(process.cwd(), 'src/modules/fitting/ui');
    const view = [
      'FittingView.vue',
      ...readdirSync(dir).filter((name) => /^useFit.*\.ts$/.test(name)),
    ]
      .map((name) => readFileSync(join(dir, name), 'utf8'))
      .join('\n');
    const labels = [
      ...view.matchAll(
        /(?:updateFit|bayUpdate|history\.record|history\.reset)\([^;]*?'([a-z]+(?: [a-z]+)*)',?\s*\)/g,
      ),
      ...view.matchAll(/label: '([a-z]+)', at:/g),
    ].map((match) => match[1]!.replace(/ (\w)/g, (_, letter: string) => letter.toUpperCase()));
    expect(labels.length).toBeGreaterThan(20);
    expect(
      labels.filter((label) => typeof lookup(`fitting.historyLabels.${label}`) !== 'string'),
    ).toEqual([]);
  });
});
