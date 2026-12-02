import { describe, expect, it } from 'vitest';
import {
  computeScrapYield,
  computeYield,
  npcStationTax,
  reprocessingSkillOf,
  skillLevelOf,
  refinedValuePerUnit,
  reprocessBatchOutput,
  reprocessOutput,
  skillMultiplier,
  type ReprocessParams,
} from '../yield';

const npcParams: ReprocessParams = {
  facility: 'npc',
  stationEfficiency: 0.5,
  rig: 'none',
  security: 'high',
  reprocessing: 5,
  efficiency: 5,
  oreProcessing: 5,
  implant: 0,
};

describe('computeYield / NPC 空间站', () => {
  it('0.5 站、R5/Re5/Op5、无植入体 = 69.575%', () => {
    // Wiki 正文写成 69.9%，但同页表格是 69.57%，且 1200 份斜长岩 ×175×69.575% ≈ 146,107 与截图一致
    expect(computeYield(npcParams)).toBeCloseTo(0.69575, 6);
  });

  it('植入体 RX-804（+4%）再乘 1.04', () => {
    expect(computeYield({ ...npcParams, implant: 0.04 })).toBeCloseTo(0.69575 * 1.04, 6);
  });

  it('零技能时等于设备效率', () => {
    expect(
      computeYield({ ...npcParams, reprocessing: 0, efficiency: 0, oreProcessing: 0 }),
    ).toBeCloseTo(0.5, 6);
  });
});

describe('computeYield / Upwell', () => {
  it('T2 改装件 + Tatara + 00 安全等级 + 满技能 + RX-804 = 90.628%', () => {
    const params: ReprocessParams = {
      facility: 'tatara',
      stationEfficiency: 0.5,
      rig: 't2',
      security: 'null',
      reprocessing: 5,
      efficiency: 5,
      oreProcessing: 5,
      implant: 0.04,
    };
    expect(computeYield(params)).toBeCloseTo(0.90628, 5);
  });

  it('安全等级加成只在有改装件时生效', () => {
    const base = { ...npcParams, facility: 'athanor' as const, security: 'null' as const };
    expect(computeYield({ ...base, rig: 'none' })).toBeCloseTo(
      (50 / 100) * 1.02 * skillMultiplier(base),
      6,
    );
    expect(computeYield({ ...base, rig: 't1' })).toBeCloseTo(
      (51 / 100) * 1.12 * 1.02 * skillMultiplier(base),
      6,
    );
  });

  it('Athanor 结构加成 2%，Tatara 5.5%', () => {
    const common = { ...npcParams, rig: 'none' as const };
    const athanor = computeYield({ ...common, facility: 'athanor' });
    const tatara = computeYield({ ...common, facility: 'tatara' });
    expect(athanor / (0.5 * skillMultiplier(common))).toBeCloseTo(1.02, 6);
    expect(tatara / (0.5 * skillMultiplier(common))).toBeCloseTo(1.055, 6);
  });
});

describe('reprocessOutput', () => {
  it('按产出向下取整', () => {
    // 400 × 0.69575 = 278.3 → 278
    expect(reprocessOutput([{ materialTypeID: 34, quantity: 400 }], 0.69575)).toEqual([
      { typeID: 34, quantity: 278 },
    ]);
  });

  it('多种矿物分别取整', () => {
    expect(
      reprocessOutput(
        [
          { materialTypeID: 34, quantity: 175 },
          { materialTypeID: 35, quantity: 70 },
        ],
        0.69575,
      ),
    ).toEqual([
      { typeID: 34, quantity: 121 },
      { typeID: 35, quantity: 48 },
    ]);
  });
});

describe('refinedValuePerUnit', () => {
  const materials = [{ materialTypeID: 34, quantity: 400 }];
  const prices = new Map([
    [34, 5],
    [35, 10],
  ]);
  const priceOf = (typeID: number) => prices.get(typeID) ?? 0;

  it('不含税（期望值，不取整）：400×0.69575×5/100 = 13.915', () => {
    expect(refinedValuePerUnit(materials, 0.69575, 100, 0, priceOf)).toBeCloseTo(13.915, 6);
  });

  it('5% 税后乘 0.95', () => {
    expect(refinedValuePerUnit(materials, 0.69575, 100, 0.05, priceOf)).toBeCloseTo(
      13.915 * 0.95,
      6,
    );
  });

  it('portionSize 为 0 时按 1 处理，避免除零', () => {
    expect(refinedValuePerUnit(materials, 0.69575, 0, 0, priceOf)).toBeCloseTo(1391.5, 6);
  });

  it('缺少价格时按 0 计算', () => {
    expect(refinedValuePerUnit(materials, 0.69575, 100, 0, () => 0)).toBe(0);
  });
});

describe('computeScrapYield', () => {
  it('50% 站 + Scrapmetal V = 55%', () => {
    expect(computeScrapYield({ facility: 'npc', stationEfficiency: 0.5, scrapmetal: 5 })).toBeCloseTo(0.55, 6);
  });
  it('30% 站 + Scrapmetal V = 33%', () => {
    expect(computeScrapYield({ facility: 'npc', stationEfficiency: 0.3, scrapmetal: 5 })).toBeCloseTo(0.33, 6);
  });
  it('建筑固定 50%，不吃改装件与建筑加成', () => {
    expect(computeScrapYield({ facility: 'tatara', stationEfficiency: 0.3, scrapmetal: 0 })).toBeCloseTo(0.5, 6);
  });
});

describe('npcStationTax', () => {
  it('0 声望 5%，6.67 声望 0%', () => {
    expect(npcStationTax(0)).toBeCloseTo(0.05, 6);
    expect(npcStationTax(6.67)).toBeCloseTo(0, 3);
  });
  it('负声望不会超过 100%，高声望不会为负', () => {
    expect(npcStationTax(-10, 0.5)).toBeLessThanOrEqual(1);
    expect(npcStationTax(10)).toBe(0);
  });
  it('站点自己的抽成（SDE reprocessingStationsTake）生效', () => {
    expect(npcStationTax(0, 0.04)).toBeCloseTo(0.04, 6);
  });
});

describe('技能选取', () => {
  it('从 dogma 属性 790 读出具体精炼技能', () => {
    expect(
      reprocessingSkillOf([
        { attributeID: 182, value: 3386 },
        { attributeID: 790, value: 60377 },
      ]),
    ).toBe(60377);
    expect(reprocessingSkillOf([{ attributeID: 182, value: 3386 }])).toBeUndefined();
    expect(reprocessingSkillOf(undefined)).toBeUndefined();
  });
  it('技能等级缺失走 fallback，越界会夹到 0~5', () => {
    expect(skillLevelOf({ 1: 9 }, 1)).toBe(5);
    expect(skillLevelOf({}, 1, 3)).toBe(3);
    expect(skillLevelOf({}, undefined)).toBe(0);
  });
});

describe('reprocessBatchOutput / 整批取整', () => {
  // EVE University Wiki 例子：120,000 个斜长岩 = 1200 份，NPC 50% 站、满技能
  const plagioclase = [
    { materialTypeID: 34, quantity: 175 },
    { materialTypeID: 36, quantity: 70 },
  ];

  it('1200 份斜长岩 → 146,107 三钛 + 58,443 类银', () => {
    const yieldRatio = computeYield(npcParams);
    expect(reprocessBatchOutput(plagioclase, yieldRatio, 1200)).toEqual([
      { typeID: 34, quantity: 146107 },
      { typeID: 36, quantity: 58443 },
    ]);
  });

  it('对整批取整，比每份各自取整多（175×0.69575=121.76 → 121 ×1200 = 145,200）', () => {
    const yieldRatio = computeYield(npcParams);
    const perPortion = reprocessOutput(plagioclase, yieldRatio)[0]!.quantity * 1200;
    expect(perPortion).toBe(145200);
    expect(reprocessBatchOutput(plagioclase, yieldRatio, 1200)[0]!.quantity).toBeGreaterThan(perPortion);
  });

  it('0 份或非法份数 → 全 0', () => {
    expect(reprocessBatchOutput(plagioclase, 0.5, 0).every((line) => line.quantity === 0)).toBe(true);
    expect(reprocessBatchOutput(plagioclase, 0.5, -3).every((line) => line.quantity === 0)).toBe(true);
  });
});
