import { describe, expect, it } from 'vitest';
import type { MiningCrystal, MiningModule } from '../catalog';
import { meetsRequirements, mineOre, type SetupInput } from '../setup';

const strip: MiningModule = {
  typeID: 17912,
  kind: 'ore',
  amount: 120,
  durationMs: 45000,
  wasteProbability: 34,
  wasteMultiplier: 1,
  requirements: [{ skillID: 3386, level: 5 }],
  chargeGroups: [482],
  fitGroups: [],
  fitTypes: [],
};
const crystal = (typeID: number, yieldMultiplier: number, durationMultiplier = 1, bonus = 0): MiningCrystal => ({
  typeID,
  groupID: 482,
  yieldMultiplier,
  durationMultiplier,
  wasteProbabilityBonus: bonus,
  wasteMultiplierBonus: 0,
  typeListID: 1,
  requirements: [{ skillID: 3386, level: 4 }],
});
const veldspar = { typeID: 1230, groupID: 462 };
const arkonor = { typeID: 22, groupID: 450 };
const ores = { typeIDs: new Set([1230]), groupIDs: new Set<number>() };

const base = (patch: Partial<SetupInput> = {}): SetupInput => ({
  module: strip,
  moduleCount: 1,
  level: () => 5,
  crystals: [
    { crystal: crystal(1, 1.5), ores },
    { crystal: crystal(2, 1.8, 0.8, 30), ores },
  ],
  crystalChoice: 'none',
  upgradeCount: 0,
  implants: [],
  burst: 'none',
  burstStrength: 1,
  extraM3PerHour: 0,
  holdCapacity: undefined,
  roundTripSeconds: 0,
  ...patch,
});

describe('mineOre', () => {
  it('技能 Mining V + Astrogeology V = ×1.25 × 1.25，不装晶体', () => {
    const { result, crystalState } = mineOre(base(), veldspar);
    expect(crystalState).toBe('none');
    expect(result.cycleYield).toBeCloseTo(120 * 1.25 * 1.25, 9);
  });

  it('选定晶体：匹配的矿石生效，不匹配时按无晶体算并标 mismatch', () => {
    const chosen = base({ crystalChoice: 2 });
    const hit = mineOre(chosen, veldspar);
    expect(hit.crystalState).toBe('applied');
    expect(hit.result.cycleYield).toBeCloseTo(120 * 1.8 * 1.5625, 9);
    expect(hit.result.cycleSeconds).toBeCloseTo(45 * 0.8, 9);
    expect(hit.result.wasteProbability).toBe(64);
    const miss = mineOre(chosen, arkonor);
    expect(miss.crystalState).toBe('mismatch');
    expect(miss.result.cycleYield).toBeCloseTo(120 * 1.5625, 9);
  });

  it('自动：选每小时产量最高的匹配晶体；没有匹配的就不用', () => {
    const auto = mineOre(base({ crystalChoice: 'auto' }), veldspar);
    expect(auto.crystal?.typeID).toBe(2); // 1.8 / 0.8 比 1.5 快
    expect(mineOre(base({ crystalChoice: 'auto' }), arkonor).crystalState).toBe('none');
  });

  it('晶体技能不够时不使用', () => {
    const low = base({ crystalChoice: 2, level: (id) => (id === 3386 ? 3 : 5) });
    expect(mineOre(low, veldspar).crystalState).toBe('unskilled');
    const auto = base({ crystalChoice: 'auto', level: (id) => (id === 3386 ? 3 : 5) });
    expect(mineOre(auto, veldspar).crystalState).toBe('none');
  });

  it('增幅器受堆叠惩罚；技能不够的增幅器被忽略', () => {
    const upgrade = { typeID: 1, kind: 'ore' as const, percent: 10, requirements: [{ skillID: 99, level: 4 }] };
    const two = mineOre(base({ upgrade, upgradeCount: 2 }), veldspar);
    expect(two.result.cycleYield).toBeCloseTo(120 * 1.5625 * 1.1 * (1 + 0.1 * 0.8691), 2);
    const lacking = mineOre(base({ upgrade, upgradeCount: 2, level: (id) => (id === 99 ? 1 : 5) }), veldspar);
    expect(lacking.result.cycleYield).toBeCloseTo(120 * 1.5625, 9);
  });

  it('冰：增幅器与爆发一起受堆叠惩罚，Ice Harvesting 技能缩短周期', () => {
    const ice: MiningModule = {
      ...strip,
      kind: 'ice',
      amount: 1000,
      durationMs: 300000,
      chargeGroups: [],
      wasteProbability: 0,
      wasteMultiplier: 0,
    };
    const upgrade = { typeID: 2, kind: 'ice' as const, percent: -9, requirements: [] };
    const { result } = mineOre(
      base({ module: ice, upgrade, upgradeCount: 1, burst: 'optimization', crystalChoice: 'auto' }),
      { typeID: 16262, groupID: 465 },
    );
    expect(result.cycleYield).toBe(1000);
    // 技能 −25%（不受惩罚）；增幅器 −9% 与爆发 −15% 同组惩罚：先大后小
    expect(result.cycleSeconds).toBeCloseTo(300 * 0.75 * 0.85 * (1 - 0.09 * 0.8691), 2);
  });

  it('植入体、额外产量、往返卸货', () => {
    const implant = { typeID: 1, yieldPercent: 5, durationPercent: 0, slot: 10 };
    const out = mineOre(
      base({ implants: [implant], extraM3PerHour: 1000, holdCapacity: 10000, roundTripSeconds: 600 }),
      veldspar,
    );
    const moduleRate = (120 * 1.5625 * 1.05 * 3600) / 45;
    expect(out.result.moduleM3PerHour).toBeCloseTo(moduleRate, 6);
    expect(out.result.m3PerHour).toBeCloseTo(moduleRate + 1000, 6);
    expect(out.result.utilisation).toBeLessThan(1);
  });
});

describe('meetsRequirements', () => {
  it('每项技能都够才算满足；没有需求恒为真', () => {
    expect(meetsRequirements([], () => 0)).toBe(true);
    expect(meetsRequirements([{ skillID: 1, level: 3 }], () => 3)).toBe(true);
    expect(meetsRequirements([{ skillID: 1, level: 3 }], () => 2)).toBe(false);
  });
});
