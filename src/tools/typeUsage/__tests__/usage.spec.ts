import { describe, expect, it } from 'vitest';
import type { SdeBlueprint, TypeRelations } from '@/core/sde';
import type { FittingIndexRow } from '@/core/sde/fittingIndex';
import {
  blueprintConsumers,
  chargesForWeapon,
  fittingsForShip,
  shipsForFitting,
  skillDependents,
  weaponsForCharge,
} from '../usage';

const relations: TypeRelations = {
  release: 'test',
  skillUsers: { '3300': [100, 1, 101, 5, 100, 2] },
  chargeUse: [
    [10, 1, 86], // 小型武器：只吃尺寸 1
    [11, 0, 86, 87], // 不限尺寸
  ],
  charges: [
    [20, 86, 1],
    [21, 86, 2],
    [22, 87, 0],
  ],
};

describe('skillDependents', () => {
  it('成对读取并去重', () => {
    expect(skillDependents(relations, 3300)).toEqual([
      { typeID: 100, level: 1 },
      { typeID: 101, level: 5 },
    ]);
    expect(skillDependents(relations, 1)).toEqual([]);
  });
});

describe('武器与弹药', () => {
  it('武器有尺寸限制时尺寸必须一致', () => {
    expect(chargesForWeapon(relations, 10).map((e) => e.typeID)).toEqual([20]);
  });

  it('尺寸为 0 表示不限，多个弹药组都算', () => {
    expect(chargesForWeapon(relations, 11).map((e) => e.typeID)).toEqual([20, 21, 22]);
  });

  it('反向：弹药 → 武器', () => {
    expect(weaponsForCharge(relations, 21).map((e) => e.typeID)).toEqual([11]);
    expect(weaponsForCharge(relations, 20).map((e) => e.typeID)).toEqual([10, 11]);
    expect(weaponsForCharge(relations, 999)).toEqual([]);
  });
});

const row = (
  typeID: number,
  categoryID: number,
  groupID: number,
  shipTypes: number[] | number = 0,
  shipGroups: number[] | number = 0,
): FittingIndexRow => [typeID, categoryID, groupID, 0, 0, 0, 0, 0, 0, shipTypes, shipGroups];

describe('船与限定装备', () => {
  const rows: FittingIndexRow[] = [
    row(1, 6, 25), // 船
    row(2, 6, 26),
    row(3, 7, 50, [1]), // 限定船型 1 的装备
    row(4, 7, 51, 0, [26]), // 限定船组 26 的装备
    row(5, 7, 52), // 无限制
  ];

  it('船 → 限定它的装备，船自己和无限制装备不算', () => {
    expect(fittingsForShip(rows, { typeID: 1, groupID: 25 }).map((e) => e.typeID)).toEqual([3]);
    expect(fittingsForShip(rows, { typeID: 2, groupID: 26 }).map((e) => e.typeID)).toEqual([4]);
  });

  it('装备 → 能装它的船；无限制返回空', () => {
    expect(shipsForFitting(rows, 3).map((e) => e.typeID)).toEqual([1]);
    expect(shipsForFitting(rows, 4).map((e) => e.typeID)).toEqual([2]);
    expect(shipsForFitting(rows, 5)).toEqual([]);
  });
});

describe('blueprintConsumers', () => {
  const blueprints: SdeBlueprint[] = [
    {
      blueprintTypeID: 1000,
      activities: {
        manufacturing: {
          materials: [{ typeID: 34, quantity: 100 }],
          products: [{ typeID: 587, quantity: 1 }],
        },
      },
    },
    {
      blueprintTypeID: 1001,
      activities: {
        manufacturing: {
          materials: [{ typeID: 34, quantity: 5 }, { typeID: 35, quantity: 1 }],
          products: [{ typeID: 588, quantity: 1 }],
        },
        invention: {
          materials: [{ typeID: 34, quantity: 2 }],
          products: [{ typeID: 2000, quantity: 1, probability: 0.3 }],
        },
      },
    },
    { blueprintTypeID: 1002, activities: { copying: { time: 1 } } },
  ];

  it('按活动分块，记录材料数量', () => {
    const sections = blueprintConsumers(blueprints, 34);
    expect(sections.map((s) => s.key)).toEqual(['manufacturing', 'invention']);
    expect(sections[0]!.entries).toEqual([
      { typeID: 587, quantity: 100 },
      { typeID: 588, quantity: 5 },
    ]);
    expect(sections[1]!.entries).toEqual([{ typeID: 2000, quantity: 2 }]);
  });

  it('没人用返回空数组', () => {
    expect(blueprintConsumers(blueprints, 99999)).toEqual([]);
  });
});
