import { describe, expect, it } from 'vitest';
import type { SdeSearchRow } from '@/api/sde';
import type { AttributeGroup, AttributeRow } from '../attributeModel';
import {
  mergeColumns,
  onlyDifferent,
  pickCompareCandidates,
  rowTones,
  toneColor,
  sortColumns,
  type CompareColumn,
} from '../compareModel';

const row = (id: string, cmpKey: string, name = id): AttributeRow => ({
  id,
  name,
  kind: 'text',
  value: cmpKey,
  cmpKey,
});
const group = (key: string, rows: AttributeRow[]): AttributeGroup => ({ key, title: key, rows });
const column = (typeID: number, groups: AttributeGroup[], metaLevel?: number): CompareColumn => ({
  typeID,
  name: String(typeID),
  metaLevel,
  groups,
});

describe('pickCompareCandidates', () => {
  const rows = [
    [1, 'a', 'a', 10, 100],
    [2, 'b', 'b', 10, 100],
    [3, 'c', 'c', 10, 200],
    [4, 'd', 'd', 11, 100],
  ] as SdeSearchRow[];

  it('只取同物品组且同市场分组的，并含当前物品', () => {
    expect(pickCompareCandidates(rows, 2, 10, 100)).toEqual({ ids: [1, 2], truncated: false });
  });

  it('当前物品不在索引里也保留', () => {
    expect(pickCompareCandidates(rows, 99, 10, 100).ids).toEqual([1, 2, 99]);
  });

  it('超过上限时截断但一定保留当前物品', () => {
    const many = Array.from({ length: 10 }, (_, i) => [i + 1, '', '', 10, 100]) as SdeSearchRow[];
    const result = pickCompareCandidates(many, 10, 10, 100, 4);
    expect(result.truncated).toBe(true);
    expect(result.ids).toHaveLength(4);
    expect(result.ids).toContain(10);
  });
});

describe('sortColumns', () => {
  it('按 meta 等级再按 typeID 排序', () => {
    const sorted = sortColumns([column(5, [], 4), column(3, [], 0), column(2, [], 4), column(9, [])]);
    expect(sorted.map((c) => c.typeID)).toEqual([3, 9, 2, 5]);
  });
});

describe('mergeColumns / onlyDifferent', () => {
  const columns = [
    column(1, [group('1', [row('a1', '5'), row('a2', '7')]), group('-1', [row('a9', 'x')])]),
    column(2, [group('1', [row('a1', '5'), row('a3', '1')]), group('-1', [row('a9', 'x')])]),
  ];

  it('按行 id 对齐，缺失的格子为 undefined，不同或缺失都算不同', () => {
    const merged = mergeColumns(columns);
    const first = merged.find((g) => g.key === '1')!;
    expect(first.rows.map((r) => [r.id, r.same])).toEqual([
      ['a1', true],
      ['a2', false],
      ['a3', false],
    ]);
    expect(first.rows[1]!.cells[1]).toBeUndefined();
    expect(merged.map((g) => g.key)).toEqual(['1', '-1']);
  });

  it('只显示不同的属性：去掉相同的行和空分组', () => {
    const result = onlyDifferent(mergeColumns(columns));
    expect(result.map((g) => g.key)).toEqual(['1']);
    expect(result[0]!.rows.map((r) => r.id)).toEqual(['a2', 'a3']);
  });
});

describe('rowTones 着色', () => {
  const num = (n: number | undefined, highIsGood?: boolean): AttributeRow | undefined =>
    n === undefined ? undefined : { ...row('x', String(n)), num: n, highIsGood };
  const make = (cells: (AttributeRow | undefined)[]) => ({ id: 'x', name: 'x', cells, same: false });

  it('越高越好：最高 good=1，最低 good=0，中间线性', () => {
    const tones = rowTones(make([num(0, true), num(5, true), num(10, true)]));
    expect(tones.map((t) => t?.good)).toEqual([0, 0.5, 1]);
    expect(tones[0]?.extreme).toBe('worst');
    expect(tones[2]?.extreme).toBe('best');
    expect(tones[1]?.extreme).toBeUndefined();
  });

  it('highIsGood 为 false 时反转', () => {
    const tones = rowTones(make([num(1, false), num(3, false)]));
    expect(tones.map((t) => t?.good)).toEqual([1, 0]);
  });

  it('没有 highIsGood 时按越高越好并标记 assumed', () => {
    const tones = rowTones(make([num(1), num(3)]));
    expect(tones.map((t) => t?.good)).toEqual([0, 1]);
    expect(tones.every((t) => t?.assumed)).toBe(true);
  });

  it('所有数值相同、只有一个数值、或非数值行都不着色', () => {
    expect(rowTones(make([num(2), num(2)])).every((t) => t === undefined)).toBe(true);
    expect(rowTones(make([num(2), undefined])).every((t) => t === undefined)).toBe(true);
    expect(rowTones(make([row('x', 'a'), row('x', 'b')])).every((t) => t === undefined)).toBe(true);
  });

  it('缺失的格子不着色，其余照常', () => {
    const tones = rowTones(make([num(1, true), undefined, num(9, true)]));
    expect(tones[1]).toBeUndefined();
    expect(tones[2]?.good).toBe(1);
  });

  it('好的偏蓝、差的偏橙，越极端越浓', () => {
    const best = toneColor({ good: 1, assumed: false });
    const worst = toneColor({ good: 0, assumed: false });
    const mid = toneColor({ good: 0.5, assumed: false });
    expect(best).toContain('40, 132, 224');
    expect(worst).toContain('232, 122, 24');
    const alpha = (c: string) => Number(c.slice(c.lastIndexOf(',') + 1, -1));
    expect(alpha(best)).toBeGreaterThan(alpha(mid));
  });
});
