/**
 * 把页面上的配置（舰船、矿机、晶体、增幅器、植入体、爆发）合成对某一种矿石的采矿结果。
 * 纯函数：技能等级、目录数据都由调用方传入，方便单测。
 */
import {
  burstDurationPercents,
  shipPercents,
  skillPercents,
  type MiningCrystal,
  type MiningImplant,
  type MiningModule,
  type MiningShip,
  type MiningUpgrade,
  type SkillBonusPerLevel,
  type SkillRequirement,
} from './catalog';
import { computeMining, crystalMatchesOre, type MiningResult } from './engine';
import type { BurstId } from '../harvest/catalog';
import type { OreSet } from './data';

export type CrystalChoice = 'auto' | 'none' | number;

export interface CrystalCandidate {
  crystal: MiningCrystal;
  /** 晶体生效的矿石；读不到时为 undefined（按不匹配处理） */
  ores: OreSet | undefined;
}

export interface SetupInput {
  module: MiningModule;
  moduleCount: number;
  ship?: MiningShip;
  level: (skillID: number | undefined) => number;
  skillBonus?: SkillBonusPerLevel;
  /** 装得上这个矿机的晶体（物品组已匹配） */
  crystals: readonly CrystalCandidate[];
  crystalChoice: CrystalChoice;
  upgrade?: MiningUpgrade;
  upgradeCount: number;
  implants: readonly MiningImplant[];
  burst: BurstId;
  burstStrength: number;
  extraM3PerHour: number;
  holdCapacity: number | undefined;
  roundTripSeconds: number;
}

/** 晶体的使用情况：没用 / 生效 / 选了但不适用这个矿石 / 技能不够 */
export type CrystalState = 'none' | 'applied' | 'mismatch' | 'unskilled';

export interface OreMining {
  result: MiningResult;
  crystal: MiningCrystal | undefined;
  crystalState: CrystalState;
}

/** 所有技能需求都满足 */
export const meetsRequirements = (
  requirements: readonly SkillRequirement[],
  level: (skillID: number | undefined) => number,
): boolean => requirements.every((entry) => level(entry.skillID) >= entry.level);

export function mineOre(input: SetupInput, ore: { typeID: number; groupID: number }): OreMining {
  const { module } = input;
  const skill = skillPercents(module.kind, input.level, input.skillBonus);
  const ship = shipPercents(input.ship, module.kind, input.level);
  const implantYield = input.implants.map((entry) => entry.yieldPercent).filter((value) => value !== 0);
  const implantDuration = input.implants.map((entry) => entry.durationPercent).filter((value) => value !== 0);

  const upgradeUsable = input.upgrade !== undefined && meetsRequirements(input.upgrade.requirements, input.level);
  const upgradePercents =
    upgradeUsable && input.upgrade
      ? Array.from({ length: Math.max(0, Math.floor(input.upgradeCount)) }, () => input.upgrade!.percent)
      : [];
  const burstDuration = burstDurationPercents(input.burst, input.burstStrength);

  const evaluate = (crystal: MiningCrystal | undefined): MiningResult =>
    computeMining({
      amount: module.amount,
      durationMs: module.durationMs,
      moduleCount: input.moduleCount,
      crystalYield: crystal?.yieldMultiplier,
      crystalDuration: crystal?.durationMultiplier,
      yieldPercents: [...skill.yieldPercents, ...ship.yieldPercents, ...implantYield],
      durationPercents: [...skill.durationPercents, ...ship.durationPercents, ...implantDuration],
      penalizedYieldPercents: module.kind === 'ore' ? upgradePercents : [],
      // 冰采集增幅器与指挥爆发都是周期加成，一起受堆叠惩罚
      penalizedDurationPercents: [...(module.kind === 'ice' ? upgradePercents : []), ...burstDuration],
      wasteProbability: module.wasteProbability + (crystal?.wasteProbabilityBonus ?? 0),
      wasteMultiplier: module.wasteMultiplier + (crystal?.wasteMultiplierBonus ?? 0),
      extraM3PerHour: input.extraM3PerHour,
      holdCapacity: input.holdCapacity,
      roundTripSeconds: input.roundTripSeconds,
    });

  const usable = (candidate: CrystalCandidate) =>
    crystalMatchesOre(candidate.ores, ore) && meetsRequirements(candidate.crystal.requirements, input.level);

  if (input.crystalChoice === 'none' || module.chargeGroups.length === 0 || input.module.kind === 'ice') {
    return { result: evaluate(undefined), crystal: undefined, crystalState: 'none' };
  }

  if (input.crystalChoice === 'auto') {
    let best: { crystal: MiningCrystal; result: MiningResult } | undefined;
    for (const candidate of input.crystals.filter(usable)) {
      const result = evaluate(candidate.crystal);
      if (!best || result.effectiveM3PerHour > best.result.effectiveM3PerHour) {
        best = { crystal: candidate.crystal, result };
      }
    }
    return best
      ? { result: best.result, crystal: best.crystal, crystalState: 'applied' }
      : { result: evaluate(undefined), crystal: undefined, crystalState: 'none' };
  }

  const chosen = input.crystals.find((candidate) => candidate.crystal.typeID === input.crystalChoice);
  if (!chosen) return { result: evaluate(undefined), crystal: undefined, crystalState: 'none' };
  if (!meetsRequirements(chosen.crystal.requirements, input.level)) {
    return { result: evaluate(undefined), crystal: chosen.crystal, crystalState: 'unskilled' };
  }
  if (!crystalMatchesOre(chosen.ores, ore)) {
    return { result: evaluate(undefined), crystal: chosen.crystal, crystalState: 'mismatch' };
  }
  return { result: evaluate(chosen.crystal), crystal: chosen.crystal, crystalState: 'applied' };
}
