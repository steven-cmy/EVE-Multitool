/**
 * 游戏客户端里复制出来的真实样本（./fixtures）：资产、合同、物品列表三种粘贴。
 * form 里的 `?` 表示文本没写明版本，页面按副本估。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseLines, type ParsedLine } from '../parse';

const lines = (name: string): ParsedLine[] =>
  parseLines(readFileSync(resolve(process.cwd(), 'src/modules/appraisal/domain/__tests__/fixtures', name), 'utf8')).lines;

const form = (line: ParsedLine) => (line.bpc ? 'bpc' : line.bpo ? 'bpo' : '?');

const blueprints = (name: string) =>
  lines(name)
    .filter((line) => line.name!.endsWith('Blueprint'))
    .map((line) => [line.name, form(line)]);

describe('蓝图版本识别（真实样本）', () => {
  it('资产：有估价的是原版，没数量没估价的副本不标原版', () => {
    expect(blueprints('assets-mixed.txt')).toEqual([
      ['Capital Emission Scope Sharpener II Blueprint', '?'],
      ['Station Container Blueprint', 'bpo'],
    ]);
    expect(blueprints('assets-copy.txt')).toEqual([
      ['Limited Jump Drive Economizer Blueprint', '?'],
    ]);
  });

  it('物品列表：没有版本信息', () => {
    expect(blueprints('items.txt')).toEqual([['Limited Jump Drive Economizer Blueprint', '?']]);
  });

  it('合同：以详情列的文字为准', () => {
    const copies = lines('contract-copies.txt');
    expect(copies).toHaveLength(16);
    expect(copies.every((line) => form(line) === 'bpc')).toBe(true);
    expect(copies[14]).toMatchObject({ bpcRuns: 50, bpcMe: 0 });

    expect(lines('contract-mixed.txt').map(form)).toEqual([
      'bpc',
      'bpo',
      'bpo',
      'bpo',
      'bpo',
      'bpc',
      'bpc',
      'bpo',
    ]);
  });

  it('名称与数量照样解析，非蓝图行不受影响', () => {
    expect(lines('items.txt').map((line) => [line.name, line.quantity])).toEqual([
      ['Limited Jump Drive Economizer Blueprint', 1],
      ['Enduring Kinetic Shield Hardener', 1],
      ["'Vehemence' Compact Large EMP Smartbomb", 3],
      ['Limited Hyperspatial Accelerator', 2],
      ['Broker Relations', 1],
    ]);
    const assets = lines('assets-mixed.txt');
    expect(assets).toHaveLength(10);
    expect(assets.map((line) => line.quantity)).toEqual([5, 5, 1, 4, 541, 304, 1, 2, 264, 337]);
    expect(assets.some((line) => line.bpc || line.error)).toBe(false);
  });

  it('第 5 列是体积之类时不当作原版', () => {
    const [line] = parseLines('Rifter Blueprint\t1\tFrigate Blueprint\tBlueprint\t0.01 m3').lines;
    expect(form(line!)).toBe('?');
  });
});
