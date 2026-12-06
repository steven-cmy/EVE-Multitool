import { describe, expect, it } from 'vitest';
import { empireIconIds, groupShipsByEmpire } from '../shipFactions';

const EMPIRES = new Map([
  [500001, 'Caldari'],
  [500003, 'Amarr'],
]);

describe('groupShipsByEmpire', () => {
  it('帝国按名称排序，海盗等其它势力合并到最后的非帝国', () => {
    const faction: Record<number, number> = { 1: 500001, 2: 500012, 3: 500003, 4: 500011, 5: 500001 };
    const buckets = groupShipsByEmpire([1, 2, 3, 4, 5], (id) => faction[id]!, EMPIRES, 'Non-Empire', 'en');
    expect(buckets.map((b) => [b.label, b.ids.length])).toEqual([
      ['Amarr', 1],
      ['Caldari', 2],
      ['Non-Empire', 2],
    ]);
    expect(buckets[2]!.faction).toBe(0);
  });

  it('没有势力信息的舰船也算非帝国', () => {
    const buckets = groupShipsByEmpire([670], () => 0, EMPIRES, 'Non-Empire', 'en');
    expect(buckets).toEqual([{ faction: 0, label: 'Non-Empire', ids: [670] }]);
  });
});

describe('empireIconIds', () => {
  it('取 T1 舰船市场分组里最常见的图标，忽略特别版和非帝国', () => {
    const icons = empireIconIds(
      [
        { faction: 500001, metaGroupID: 1, marketIconID: 20966 },
        { faction: 500001, metaGroupID: 1, marketIconID: 20966 },
        { faction: 500001, metaGroupID: 1, marketIconID: 1443 },
        { faction: 500001, metaGroupID: 4, marketIconID: 1443 },
        { faction: 500012, metaGroupID: 1, marketIconID: 5 },
      ],
      EMPIRES,
    );
    expect([...icons]).toEqual([[500001, 20966]]);
  });
});
