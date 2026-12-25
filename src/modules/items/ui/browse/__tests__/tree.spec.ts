import { describe, expect, it } from 'vitest';
import type { RepresentativeTypes, SdeCategory, SdeGroup, SdeMarketGroup } from '@/core/sde';
import { buildCategoryTree, buildMarketTree } from '../tree';

const icons = {
  byMarketGroup: new Map([[1, 34], [2, 34]]),
  byGroup: new Map([[10, 34]]),
  byCategory: new Map([[100, 34]]),
} as unknown as RepresentativeTypes;

const market = [
  { marketGroupID: 1, name: { en: 'Ships' } },
  { marketGroupID: 2, parentGroupID: 1, name: { en: 'Frigates' } },
  { marketGroupID: 3, parentGroupID: 1, name: { en: 'Empty' } },
  { marketGroupID: 4, name: { en: 'Empty root' } },
  { marketGroupID: 5, parentGroupID: 4, name: { en: 'Empty child' } },
] as unknown as SdeMarketGroup[];

describe('市场分组树', () => {
  it('没有已发布物品的分组连同下级一起隐藏', () => {
    const tree = buildMarketTree(market, 'en', icons);
    expect(tree.map((node) => node.key)).toEqual(['mg:1']);
    expect(tree[0]!.children.map((node) => node.key)).toEqual(['mg:2']);
  });

  it('索引没加载好时先全部显示', () => {
    expect(buildMarketTree(market, 'en').map((node) => node.key)).toEqual(['mg:4', 'mg:1']);
  });
});

describe('分类树', () => {
  const categories = [
    { categoryID: 100, published: true, name: { en: 'Ship' } },
    { categoryID: 200, published: true, name: { en: 'Reaction' } },
  ] as unknown as SdeCategory[];
  const groups = [
    { groupID: 10, categoryID: 100, published: true, name: { en: 'Frigate' } },
    { groupID: 11, categoryID: 100, published: true, name: { en: 'Empty' } },
    { groupID: 20, categoryID: 200, published: true, name: { en: 'Empty' } },
  ] as unknown as SdeGroup[];

  it('隐藏空物品组和因此变空的分类', () => {
    const tree = buildCategoryTree(categories, groups, 'en', false, icons);
    expect(tree.map((node) => node.key)).toEqual(['cat:100']);
    expect(tree[0]!.children.map((node) => node.key)).toEqual(['grp:10']);
  });

  it('打开“显示未发布”后全部显示', () => {
    const tree = buildCategoryTree(categories, groups, 'en', true, icons);
    expect(tree).toHaveLength(2);
    expect(tree.flatMap((node) => node.children)).toHaveLength(3);
  });

  it('当前打开的未发布物品组总是显示，其他的仍隐藏', () => {
    const hidden = [
      ...groups,
      { groupID: 30, categoryID: 300, published: false, name: { en: 'Wormhole' } },
      { groupID: 31, categoryID: 300, published: false, name: { en: 'Other' } },
    ] as unknown as SdeGroup[];
    const all = [...categories, { categoryID: 300, published: false, name: { en: 'Celestial' } }] as unknown as SdeCategory[];
    const tree = buildCategoryTree(all, hidden, 'en', false, icons, 'grp:30');
    expect(tree.map((node) => node.key)).toEqual(['cat:300', 'cat:100']);
    expect(tree[0]!.children.map((node) => node.key)).toEqual(['grp:30']);
  });
});
