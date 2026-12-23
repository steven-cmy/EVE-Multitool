import { describe, expect, it } from 'vitest';
import type { FittingIndexRow } from '@/core/sde';
import { menuLists, slotBuckets, type MenuRow } from '../menuLists';
import { shipAllowed } from '../shipFilter';

// [typeID, category, group, meta, marketGroup, slot, 0, 0, 0, 0, 0, 0, family]
const mod = (id: number, group: number, meta: number, market: number, family = id): MenuRow => [
  id,
  7,
  group,
  meta,
  market,
  2,
  0,
  0,
  0,
  0,
  0,
  0,
  family,
];

describe('menuLists', () => {
  const rows: MenuRow[] = [
    mod(1, 52, 1, 1935, 1), // 跃迁扰断器 I
    mod(2, 52, 2, 1935, 1), // 跃迁扰断器 II（同家族）
    mod(3, 52, 1, 1936, 3), // 跃迁扰频器 I
    mod(4, 52, 2, 1936, 3),
    mod(5, 40, 1, 999, 5), // 别的父分组
    mod(10, 46, 15, 0, 10), // 深渊装备（无家族）
    [11, 8, 90, 1, 1935, 2, 0, 0, 0, 0, 0, 0, 11], // 弹药，不算装备
  ];
  const marketParent = new Map<number, number | undefined>([
    [1935, 100],
    [1936, 100],
    [999, 200],
  ]);

  it('变种 = 同家族的其它 meta 级别', () => {
    const result = menuLists({ row: rows[0]!, rows, marketParent });
    expect(result.variants).toEqual([2]);
  });

  it('相似按父市场分组放宽：不限 meta 类别，不含自己的市场分组、别的父分组和弹药', () => {
    const faction = mod(30, 52, 4, 1936, 30);
    const result = menuLists({ row: rows[1]!, rows: [...rows, faction], marketParent });
    // T2 扰断器的相似里有 T1、T2 和势力扰频器
    expect(result.similar).toEqual([3, 4, 30]);
  });

  it('相似仍限制同槽位', () => {
    const otherSlot: MenuRow = [31, 7, 52, 1, 1936, 1, 0, 0, 0, 0, 0, 0, 31];
    const result = menuLists({ row: rows[0]!, rows: [...rows, otherSlot], marketParent });
    expect(result.similar).toEqual([3, 4]);
  });

  it('装不上当前船的变种也不列出', () => {
    const result = menuLists({ row: rows[0]!, rows, marketParent, allowed: (row) => row[0] !== 2 });
    expect(result.variants).toEqual([]);
  });

  it('深渊装备的变种 = 原版装备的所有 meta 级别', () => {
    const bases = new Map([[10, [1, 2, 3]]]);
    const result = menuLists({ row: rows[5]!, rows, abyssalBases: bases, marketParent });
    expect(result.variants).toEqual([1, 2, 3]);
    // 相似按原版（2 号）处理：它所在的市场分组不出现，只剩另一组里不在变种里的 4 号
    expect(result.similar).toEqual([4]);
  });

  it('深渊装备的相似参照原版：同父分组的其它组出现', () => {
    const extra: MenuRow = mod(20, 52, 2, 1936, 20);
    const bases = new Map([[10, [1, 2]]]);
    const result = menuLists({
      row: rows[5]!,
      rows: [...rows, extra],
      abyssalBases: bases,
      marketParent,
    });
    expect(result.variants).toEqual([1, 2]);
    expect(result.similar).toEqual([3, 4, 20]);
  });

  it('没有映射的深渊装备退回家族逻辑（无变种）', () => {
    expect(menuLists({ row: rows[5]!, rows, marketParent }).variants).toEqual([]);
  });
});

describe('相似的静态预筛', () => {
  const ship = { typeID: 587, groupID: 25, rigSize: 1 };
  // [typeID, category, group, meta, market, slot, cpu, pg, calibration, shipTypes, shipGroups, rigSize, family, booster, bandwidth, fitsTo]
  const row = (
    id: number,
    slot: number,
    shipTypes: number[] | 0,
    shipGroups: number[] | 0,
    rigSize = 0,
    fitsTo = 0,
  ): MenuRow => [id, 7, 1, 1, 2, slot, 0, 0, 0, shipTypes, shipGroups, rigSize, id, 0, 0, fitsTo];
  const allowed = (entry: MenuRow, kind: 'medium' | 'rig' | 'subsystem' = 'medium') =>
    shipAllowed(entry as FittingIndexRow, ship, kind);

  it('船型、船组、改装件尺寸、子系统限定船型', () => {
    expect(allowed(row(1, 2, [587], 0))).toBe(true);
    expect(allowed(row(2, 2, [588], 0))).toBe(false);
    expect(allowed(row(3, 2, 0, [25]))).toBe(true);
    expect(allowed(row(4, 2, 0, [26]))).toBe(false);
    expect(allowed(row(5, 4, 0, 0, 1), 'rig')).toBe(true);
    expect(allowed(row(6, 4, 0, 0, 2), 'rig')).toBe(false);
    expect(allowed(row(7, 5, 0, 0, 0, 587), 'subsystem')).toBe(true);
    expect(allowed(row(8, 5, 0, 0, 0, 588), 'subsystem')).toBe(false);
  });

  it('menuLists 只保留通过预筛的相似候选', () => {
    const rows = [row(1, 2, 0, 0), [2, 7, 1, 1, 3, 2, 0, 0, 0, [588], 0], [3, 7, 1, 1, 3, 2]];
    const result = menuLists({
      row: rows[0]!,
      rows,
      marketParent: new Map([
        [2, 100],
        [3, 100],
      ]),
      allowed: (entry) => allowed(entry),
    });
    expect(result.similar).toEqual([3]);
  });

  it('slotBuckets 按槽位分桶，只含装备', () => {
    const buckets = slotBuckets([row(1, 2, 0, 0), row(2, 1, 0, 0), [3, 8, 1, 1, 1, 2]]);
    expect(buckets.get(2)?.map((entry) => entry[0])).toEqual([1]);
    expect(buckets.get(1)?.map((entry) => entry[0])).toEqual([2]);
  });
});
