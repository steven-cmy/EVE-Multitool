import { describe, expect, it } from 'vitest';
import { buildRepresentativeTypes } from '../icons';

describe('buildRepresentativeTypes', () => {
  const rows: [number, number, number][] = [
    [35, 18, 1857],
    [34, 18, 1857],
    [587, 25, 64],
    [9, 30, 0],
  ];
  const groups = [
    { groupID: 18, categoryID: 4 },
    { groupID: 25, categoryID: 6 },
    { groupID: 30, categoryID: 6 },
  ];
  const parents = new Map<number, number | undefined>([
    [1857, 1031],
    [1031, 2],
    [2, undefined],
    [64, 4],
    [4, undefined],
  ]);

  it('取每个分组/分类下编号最小的物品', () => {
    const result = buildRepresentativeTypes(rows, groups, parents);
    expect(result.byGroup.get(18)).toBe(34);
    expect(result.byCategory.get(6)).toBe(9);
    expect(result.byCategory.get(4)).toBe(34);
  });

  it('市场分组的代表物品向祖先传递，marketGroupID 为 0 的物品不计入', () => {
    const result = buildRepresentativeTypes(rows, groups, parents);
    expect(result.byMarketGroup.get(1857)).toBe(34);
    expect(result.byMarketGroup.get(2)).toBe(34);
    expect(result.byMarketGroup.get(4)).toBe(587);
    expect(result.byMarketGroup.has(0)).toBe(false);
  });

  it('父分组数据成环时不会死循环', () => {
    const loop = new Map<number, number | undefined>([[1, 2], [2, 1]]);
    const result = buildRepresentativeTypes([[5, 1, 1]], [], loop);
    expect(result.byMarketGroup.get(2)).toBe(5);
  });
});
