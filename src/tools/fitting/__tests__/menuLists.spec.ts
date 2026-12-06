import { describe, expect, it } from 'vitest';
import { menuLists, type MenuRow } from '../menuLists';

// [typeID, category, group, meta, marketGroup, slot, 0, 0, 0, 0, 0, 0, family]
const mod = (id: number, group: number, meta: number, market: number, family = id): MenuRow => [
  id, 7, group, meta, market, 2, 0, 0, 0, 0, 0, 0, family,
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

  it('相似按父市场分组放宽：扰断器的相似包含扰频器，不含别的父分组和弹药', () => {
    const result = menuLists({ row: rows[0]!, rows, marketParent });
    expect(result.similar).toEqual([3]);
  });

  it('深渊装备的变种 = 原版装备的所有 meta 级别', () => {
    const bases = new Map([[10, [1, 2, 3]]]);
    const result = menuLists({ row: rows[5]!, rows, abyssalBases: bases, marketParent });
    expect(result.variants).toEqual([1, 2, 3]);
    // 相似按原版（meta 最高的 2 号）处理：同 meta、同父市场分组、不在变种里的 4 号
    expect(result.similar).toEqual([4]);
  });

  it('深渊装备的相似参照原版：原版同类（同 meta、同父分组）出现', () => {
    const extra: MenuRow = mod(20, 52, 2, 1936, 20);
    const bases = new Map([[10, [1, 2]]]);
    const result = menuLists({ row: rows[5]!, rows: [...rows, extra], abyssalBases: bases, marketParent });
    expect(result.variants).toEqual([1, 2]);
    expect(result.similar).toEqual([4, 20]);
  });

  it('没有映射的深渊装备退回家族逻辑（无变种）', () => {
    expect(menuLists({ row: rows[5]!, rows, marketParent }).variants).toEqual([]);
  });
});
