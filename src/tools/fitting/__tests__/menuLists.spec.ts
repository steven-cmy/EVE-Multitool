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
    expect(result.similar).toEqual([]);
  });

  it('没有映射的深渊装备退回家族逻辑（无变种）', () => {
    expect(menuLists({ row: rows[5]!, rows, marketParent }).variants).toEqual([]);
  });

  it('相似排除这艘船装不了的：船组限制、改装件尺寸', () => {
    const restricted: MenuRow = [6, 7, 52, 1, 1936, 2, 0, 0, 0, 0, [999], 0, 6]; // 只能装 999 组的船
    const rigSmall: MenuRow = [7, 7, 773, 1, 1936, 4, 0, 0, 0, 0, 0, 1, 7];
    const rigLarge: MenuRow = [8, 7, 773, 1, 1936, 4, 0, 0, 0, 0, 0, 3, 8];
    const self: MenuRow = [9, 7, 773, 1, 1935, 4, 0, 0, 0, 0, 0, 1, 9];
    const all = [...rows, restricted, rigSmall, rigLarge, self];
    const ship = { typeID: 1, groupID: 25, rigSize: 1 };
    const result = menuLists({ row: rows[0]!, rows: all, marketParent, ship });
    expect(result.similar).toContain(3);
    expect(result.similar).not.toContain(6);
    expect(menuLists({ row: self, rows: all, marketParent: new Map([[1935, 100], [1936, 100]]), ship, slotKind: 'rig' }).similar).toEqual([7]);
  });
});
