import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeTypeFlags, createRefiningCollector } from '../../../../../scripts/typeFlags.mjs';
import type { TypeRelations } from '@/core/sde';
import type { FittingIndexRow } from '@/core/sde/fittingIndex';
import { chargesForWeapon, fittingsForShip, shipsForFitting, skillDependents, weaponsForCharge } from '../usage';

const relations: TypeRelations = {
  release: 'test',
  skillUsers: { '3300': [100, 1], '3301': [] },
  chargeUse: [
    [10, 1, 86],
    [11, 0, 99], // 没有任何弹药
  ],
  charges: [
    [20, 86, 1],
    [21, 86, 2],
  ],
};

const row = (typeID: number, categoryID: number, groupID: number, shipTypes: number[] | number = 0, shipGroups: number[] | number = 0): FittingIndexRow =>
  [typeID, categoryID, groupID, 0, 0, 0, 0, 0, 0, shipTypes, shipGroups];

const fittingRows: FittingIndexRow[] = [
  row(1, 6, 25), // 船
  row(2, 6, 26),
  row(3, 7, 50, [1]), // 限定船 1
  row(5, 7, 52), // 无限制
  row(6, 7, 53, [999]), // 限定一艘不存在的船
];

const flags = computeTypeFlags({
  ...relations,
  fittingRows,
  materialIDs: [34],
  manufacturing: [587, 587, 588],
  reaction: [16670],
  refinedFrom: [35, 34, 34],
  refinesInto: [1230, 587],
  npcTraded: [3300, 34, 34],
  missionReward: [35],
  dungeonDrop: [38, 37, 38],
});

describe('computeTypeFlags', () => {
  it('产物清单去重排序', () => {
    expect(flags.manufacturing).toEqual([587, 588]);
    expect(flags.reaction).toEqual([16670]);
    expect(flags.refinedFrom).toEqual([34, 35]);
    expect(flags.refinesInto).toEqual([587, 1230]);
    expect(flags.npcTraded).toEqual([34, 3300]);
    expect(flags.missionReward).toEqual([35]);
    expect(flags.dungeonDrop).toEqual([37, 38]);
  });

  it('被使用：材料、有依赖的技能、有武器的弹药、有船的限定装备', () => {
    expect(flags.usedBy).toEqual([3, 20, 34, 3300]);
  });

  it('配合使用：有弹药的武器、有限定装备的船', () => {
    expect(flags.usedWith).toEqual([1, 10]);
  });

  it('和前端 usage.ts 的判断一致', () => {
    for (const item of fittingRows.filter((entry) => entry[1] !== 6)) {
      expect(flags.usedBy.includes(item[0])).toBe(shipsForFitting(fittingRows, item[0]).length > 0);
    }
    for (const ship of fittingRows.filter((entry) => entry[1] === 6)) {
      const has = fittingsForShip(fittingRows, { typeID: ship[0], groupID: ship[2] }).length > 0;
      expect(flags.usedWith.includes(ship[0])).toBe(has);
    }
    for (const weapon of relations.chargeUse) {
      expect(flags.usedWith.includes(weapon[0]!)).toBe(
        chargesForWeapon(relations, weapon[0]!).length > 0,
      );
    }
    for (const charge of relations.charges) {
      expect(flags.usedBy.includes(charge[0]!)).toBe(weaponsForCharge(relations, charge[0]!).length > 0);
    }
    expect(skillDependents(relations, 3301)).toEqual([]);
    expect(flags.usedBy.includes(3301)).toBe(false);
  });
});

describe('createRefiningCollector', () => {
  it('只算已发布的来源，不算淘汰的批量压缩矿；随机产物也算', () => {
    const collector = createRefiningCollector();
    collector.addType(1230, 'Veldspar', 100);
    collector.addType(28432, 'Batch Compressed Veldspar', 1);
    collector.addType(90041, 'Prismaticite', 100);
    collector.addType(587, 'Rifter', 1);
    collector.addMaterials({ typeID: 90041, materials: [], randomizedMaterials: [{ materialTypeID: 40 }] });
    collector.addMaterials({ typeID: 1230, materials: [{ materialTypeID: 34 }] });
    collector.addMaterials({ typeID: 28432, materials: [{ materialTypeID: 99 }] });
    collector.addMaterials({ typeID: 587, materials: [{ materialTypeID: 35 }] });
    collector.addMaterials({ typeID: 7, materials: [{ materialTypeID: 98 }] }); // 未发布
    const { materialIDs, sourceIDs, portions } = collector.finish();
    expect([...materialIDs].sort()).toEqual([34, 35, 40]);
    expect(sourceIDs).toEqual([90041, 1230, 587]);
    expect(portions).toEqual([1230, 100, 90041, 100]);
  });
});

// 构建产物是真实 SDE 生成的才核对一批典型物品；没有产物，或者是 e2e 的固定最小索引（release 为 fixture）时跳过
const flagsFile = path.join(process.cwd(), 'public', 'sde', 'type-flags.json');
const isRealIndex = (): boolean => {
  try {
    return JSON.parse(fs.readFileSync(flagsFile, 'utf8')).release !== 'fixture';
  } catch {
    return false;
  }
};

describe.skipIf(!isRealIndex())('真实 type-flags.json', () => {
  const real = fs.existsSync(flagsFile)
    ? (JSON.parse(fs.readFileSync(flagsFile, 'utf8')) as ReturnType<typeof computeTypeFlags>)
    : undefined;

  // 舰船、装备、弹药、无人机、组件：都有制造蓝图，必须出现“工业”标签
  const manufacturable: [string, number][] = [
    ['Rifter', 587],
    ['Caracal', 621],
    ['Tengu', 29984],
    ['Heavy Missile Launcher II', 2410],
    ['Scourge Heavy Missile', 209],
    ['Antimatter Charge S', 222],
    ['Hobgoblin II', 2456],
    ['Capital Armor Plates', 21017],
    ['Nanite Repair Paste', 28668],
  ];

  it.each(manufacturable)('%s 显示工业标签', (_name, typeID) => {
    expect(real!.manufacturing).toContain(typeID);
  });

  it('矿物和技能没有制造蓝图', () => {
    expect(real!.manufacturing).not.toContain(34); // Tritanium
    expect(real!.manufacturing).not.toContain(3300); // Gunnery
  });

  it('典型的被使用 / 配合使用', () => {
    expect(real!.usedBy).toContain(34); // 材料
    expect(real!.usedBy).toContain(3300); // 技能
    expect(real!.usedBy).toContain(209); // 弹药 → 武器
    expect(real!.usedWith).toContain(2410); // 发射器 → 弹药
    expect(real!.usedWith).toContain(29984); // 限定它的装备
  });
});
