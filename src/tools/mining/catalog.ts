/**
 * 把 SDE 的 typeDogma 解析成采矿引擎要用的数据（纯函数，可单测）。
 * 舰船加成按“属性 → 技能”登记（属性名见 SDE dogmaAttributes），数值取自舰船自己的属性，
 * 都是 postPercent，彼此相乘、不受堆叠惩罚。
 */
import { burstPercents, type BurstId } from '../harvest/catalog';

export interface DogmaLike {
  dogmaAttributes: { attributeID: number; value: number }[];
}

export const ATTR = {
  /** 采矿量（m³/周期） */
  amount: 77,
  /** 周期（毫秒） */
  duration: 73,
  hiSlots: 14,
  /** 舰船的采矿舱容量 */
  miningHold: 1556,
  /** 矿机、植入体、技能的产量加成（miningAmountBonus） */
  yieldBonus: 434,
  /** 冰采集增幅器、植入体、技能的周期加成（iceHarvestCycleBonus，负数＝缩短） */
  iceDurationBonus: 780,
  wasteMultiplier: 3153,
  wasteProbability: 3154,
  /** 晶体 */
  crystalYield: 782,
  crystalDuration: 3161,
  crystalTypeList: 3148,
  crystalWasteMultiplierBonus: 3159,
  crystalWasteProbabilityBonus: 3160,
  /** 矿机能装填的晶体物品组 */
  chargeGroup1: 604,
  chargeGroup2: 605,
} as const;

/** 矿机可装配的舰船限制：舰船组（canFitShipGroup01-04）与具体舰船（canFitShipType1-4） */
const FIT_GROUP_ATTRIBUTES = [1298, 1299, 1300, 1301] as const;
const FIT_TYPE_ATTRIBUTES = [1302, 1303, 1304, 1305] as const;

/** 矿机所在物品组：Mining Laser（含冰采集器）与 Frequency Mining Laser（Strip Miner 与 Modulated 系） */
export const MINER_GROUP_IDS: readonly number[] = [54, 483];
/** 挖矿晶体物品组：普通与月矿晶体、Mercoxit 晶体 */
export const CRYSTAL_GROUP_IDS: readonly number[] = [482, 663];
/** 采矿增幅器（Mining Laser Upgrade / Ice Harvester Upgrade）物品组 */
export const UPGRADE_GROUP_ID = 546;

/** 技能 typeID */
export const SKILL = {
  mining: 3386,
  astrogeology: 3410,
  iceHarvesting: 16281,
  miningFrigate: 32918,
  expeditionFrigates: 33856,
  miningBarge: 17940,
  exhumers: 22551,
  miningDestroyer: 89241,
  industrialCommandShips: 29637,
} as const;

export const attributeOf = (dogma: DogmaLike | undefined, attributeID: number): number | undefined =>
  dogma?.dogmaAttributes.find((entry) => entry.attributeID === attributeID)?.value;

export interface SkillRequirement {
  skillID: number;
  level: number;
}

/** 直接技能需求（属性对 182/277、183/278、184/279） */
export function requirementsOf(dogma: DogmaLike | undefined): SkillRequirement[] {
  const out: SkillRequirement[] = [];
  for (const [skillAttr, levelAttr] of [
    [182, 277],
    [183, 278],
    [184, 279],
  ] as const) {
    const skillID = attributeOf(dogma, skillAttr);
    const level = attributeOf(dogma, levelAttr);
    if (skillID && level) out.push({ skillID, level });
  }
  return out;
}

export type MinerKind = 'ore' | 'ice';

export interface MiningModule {
  typeID: number;
  kind: MinerKind;
  amount: number;
  durationMs: number;
  wasteProbability: number;
  wasteMultiplier: number;
  requirements: SkillRequirement[];
  /** 能装填的晶体物品组；空数组表示不用晶体 */
  chargeGroups: number[];
  /** 装配限制：非空时只有这些舰船组/舰船能装 */
  fitGroups: number[];
  fitTypes: number[];
}

const positive = (values: (number | undefined)[]): number[] =>
  values.filter((value): value is number => typeof value === 'number' && value > 0);

/** 矿机；没有采矿量或周期（深渊矿机的基础类型）返回 undefined。需要 Ice Harvesting 的是冰采集器 */
export function parseMiner(typeID: number, dogma: DogmaLike | undefined): MiningModule | undefined {
  const amount = attributeOf(dogma, ATTR.amount);
  const durationMs = attributeOf(dogma, ATTR.duration);
  if (!amount || !durationMs) return undefined;
  const requirements = requirementsOf(dogma);
  return {
    typeID,
    kind: requirements.some((entry) => entry.skillID === SKILL.iceHarvesting) ? 'ice' : 'ore',
    amount,
    durationMs,
    wasteProbability: attributeOf(dogma, ATTR.wasteProbability) ?? 0,
    wasteMultiplier: attributeOf(dogma, ATTR.wasteMultiplier) ?? 0,
    requirements,
    chargeGroups: positive([attributeOf(dogma, ATTR.chargeGroup1), attributeOf(dogma, ATTR.chargeGroup2)]),
    fitGroups: positive(FIT_GROUP_ATTRIBUTES.map((id) => attributeOf(dogma, id))),
    fitTypes: positive(FIT_TYPE_ATTRIBUTES.map((id) => attributeOf(dogma, id))),
  };
}

/** 这个矿机能不能装到这艘船上；没有装配限制的矿机哪里都能装 */
export function canFitModule(
  module: Pick<MiningModule, 'fitGroups' | 'fitTypes'>,
  ship: { typeID: number; groupID: number },
): boolean {
  if (module.fitGroups.length === 0 && module.fitTypes.length === 0) return true;
  return module.fitGroups.includes(ship.groupID) || module.fitTypes.includes(ship.typeID);
}

export interface MiningCrystal {
  typeID: number;
  /** 晶体自己的物品组，对应矿机的 chargeGroups */
  groupID: number;
  yieldMultiplier: number;
  durationMultiplier: number;
  /** 加到矿机残渣概率上的百分点 */
  wasteProbabilityBonus: number;
  wasteMultiplierBonus: number;
  /** 生效的矿石列表（SDE typeLists） */
  typeListID: number | undefined;
  requirements: SkillRequirement[];
}

export function parseCrystal(
  typeID: number,
  groupID: number,
  dogma: DogmaLike | undefined,
): MiningCrystal | undefined {
  const yieldMultiplier = attributeOf(dogma, ATTR.crystalYield);
  if (!yieldMultiplier) return undefined;
  return {
    typeID,
    groupID,
    yieldMultiplier,
    durationMultiplier: attributeOf(dogma, ATTR.crystalDuration) ?? 1,
    wasteProbabilityBonus: attributeOf(dogma, ATTR.crystalWasteProbabilityBonus) ?? 0,
    wasteMultiplierBonus: attributeOf(dogma, ATTR.crystalWasteMultiplierBonus) ?? 0,
    typeListID: attributeOf(dogma, ATTR.crystalTypeList),
    requirements: requirementsOf(dogma),
  };
}

/** 采矿增幅器：产量（采矿）或周期（冰）加成 */
export interface MiningUpgrade {
  typeID: number;
  kind: MinerKind;
  /** 百分数：采矿为正（提高产量），冰为负（缩短周期） */
  percent: number;
  requirements: SkillRequirement[];
}

export function parseUpgrade(typeID: number, dogma: DogmaLike | undefined): MiningUpgrade | undefined {
  const requirements = requirementsOf(dogma);
  const yieldBonus = attributeOf(dogma, ATTR.yieldBonus);
  if (yieldBonus) return { typeID, kind: 'ore', percent: yieldBonus, requirements };
  const iceBonus = attributeOf(dogma, ATTR.iceDurationBonus);
  if (iceBonus) return { typeID, kind: 'ice', percent: iceBonus, requirements };
  return undefined;
}

/** 舰船上与采矿有关的加成：skillID 有值＝每级技能一份，没有＝舰船角色加成（固定） */
export interface ShipBonusDef {
  attributeID: number;
  kind: 'oreYield' | 'oreDuration' | 'iceDuration';
  skillID?: number;
  /** 只对这些舰船生效（同一个属性在不同舰船上含义不同时用） */
  onlyShips?: readonly number[];
}

/** 采矿驱逐舰：Mining Destroyer 每级的采矿产量，这一类舰船的 shipBonusOreDestroyer1 才是产量加成 */
export const DESTROYER_YIELD_SHIPS: readonly number[] = [89240, 89647, 89649];

export const SHIP_BONUS_DEFS: readonly ShipBonusDef[] = [
  // 产量：采矿护卫舰 / 远征护卫舰 / 驳船 / 采掘者 / 采矿驱逐舰技能，以及各舰船角色加成
  { attributeID: 1842, kind: 'oreYield', skillID: SKILL.miningFrigate },
  { attributeID: 3191, kind: 'oreYield', skillID: SKILL.expeditionFrigates },
  { attributeID: 3181, kind: 'oreYield', skillID: SKILL.miningBarge },
  { attributeID: 3197, kind: 'oreYield', skillID: SKILL.exhumers },
  { attributeID: 5820, kind: 'oreYield', skillID: SKILL.miningDestroyer, onlyShips: DESTROYER_YIELD_SHIPS },
  { attributeID: 3177, kind: 'oreYield' },
  { attributeID: 5986, kind: 'oreYield' },
  // 矿机周期
  { attributeID: 3193, kind: 'oreDuration', skillID: SKILL.exhumers },
  { attributeID: 3230, kind: 'oreDuration' },
  // 冰采集周期
  { attributeID: 3182, kind: 'iceDuration', skillID: SKILL.miningBarge },
  { attributeID: 3194, kind: 'iceDuration', skillID: SKILL.exhumers },
  { attributeID: 3240, kind: 'iceDuration', skillID: SKILL.miningFrigate },
  { attributeID: 3167, kind: 'iceDuration', skillID: SKILL.expeditionFrigates },
  { attributeID: 3178, kind: 'iceDuration' },
];

/** 可选的采矿舰船（SDE 里带有上述加成属性的矿船，加上 Orca / Porpoise / Rorqual 这类采矿指挥舰） */
export const MINING_SHIP_IDS: readonly number[] = [
  32880, // Venture
  89648, // Venture Consortium Issue
  33697, // Prospect
  37135, // Endurance
  89240, // Pioneer
  89647, // Pioneer Consortium Issue
  89649, // Outrider
  91174, // Perseverance
  17480, // Procurer
  17478, // Retriever
  17476, // Covetor
  22546, // Skiff
  22548, // Mackinaw
  22544, // Hulk
  42244, // Porpoise
  28606, // Orca
  28352, // Rorqual
];

export interface ShipBonus extends ShipBonusDef {
  /** SDE 里的原始数值（每级或固定，单位百分数） */
  value: number;
}

export interface MiningShip {
  typeID: number;
  groupID: number;
  hiSlots: number | undefined;
  /** 采矿舱容量（m³） */
  miningHold: number | undefined;
  bonuses: ShipBonus[];
}

export function parseShip(typeID: number, groupID: number, dogma: DogmaLike | undefined): MiningShip {
  const bonuses: ShipBonus[] = [];
  for (const def of SHIP_BONUS_DEFS) {
    if (def.onlyShips && !def.onlyShips.includes(typeID)) continue;
    const value = attributeOf(dogma, def.attributeID);
    if (value !== undefined && value !== 0) bonuses.push({ ...def, value });
  }
  return {
    typeID,
    groupID,
    hiSlots: attributeOf(dogma, ATTR.hiSlots),
    miningHold: attributeOf(dogma, ATTR.miningHold),
    bonuses,
  };
}

/** 某艘船在给定技能等级下的产量/周期加成（百分数列表，直接交给引擎） */
export function shipPercents(
  ship: Pick<MiningShip, 'bonuses'> | undefined,
  kind: MinerKind,
  skillLevel: (skillID: number | undefined) => number,
): { yieldPercents: number[]; durationPercents: number[] } {
  const yieldPercents: number[] = [];
  const durationPercents: number[] = [];
  for (const bonus of ship?.bonuses ?? []) {
    const value = bonus.skillID === undefined ? bonus.value : bonus.value * skillLevel(bonus.skillID);
    if (value === 0) continue;
    if (kind === 'ore' && bonus.kind === 'oreYield') yieldPercents.push(value);
    else if (kind === 'ore' && bonus.kind === 'oreDuration') durationPercents.push(value);
    else if (kind === 'ice' && bonus.kind === 'iceDuration') durationPercents.push(value);
  }
  return { yieldPercents, durationPercents };
}

/**
 * 角色技能带来的加成：Mining 与 Astrogeology 每级各 +5% 采矿量，Ice Harvesting 每级 −5% 冰采集周期。
 * 每级数值取自技能自己的属性（读不到用这里的默认），都不受堆叠惩罚。
 */
export interface SkillBonusPerLevel {
  mining: number;
  astrogeology: number;
  iceHarvesting: number;
}

export const DEFAULT_SKILL_BONUS: SkillBonusPerLevel = { mining: 5, astrogeology: 5, iceHarvesting: -5 };

export function skillPercents(
  kind: MinerKind,
  skillLevel: (skillID: number | undefined) => number,
  perLevel: SkillBonusPerLevel = DEFAULT_SKILL_BONUS,
): { yieldPercents: number[]; durationPercents: number[] } {
  if (kind === 'ice') {
    return { yieldPercents: [], durationPercents: [perLevel.iceHarvesting * skillLevel(SKILL.iceHarvesting)] };
  }
  return {
    yieldPercents: [
      perLevel.mining * skillLevel(SKILL.mining),
      perLevel.astrogeology * skillLevel(SKILL.astrogeology),
    ],
    durationPercents: [],
  };
}

/** 植入体：槽位 7 的 Michi's Excavation Augmentor 与槽位 10 的 Highwall（产量）、Yeti（冰周期）系列 */
export const MINING_IMPLANT_IDS: readonly number[] = [
  20700, // Michi's Excavation Augmentor（槽 7）
  27102, // 'Highwall' Mining MX-1001（槽 10）
  22534, // MX-1003
  22535, // MX-1005
  27103, // 'Yeti' Ice Harvesting IH-1001（槽 10）
  22570, // IH-1003
  22571, // IH-1005
];

export interface MiningImplant {
  typeID: number;
  /** 产量加成（百分数，正）；冰周期植入体为 0 */
  yieldPercent: number;
  /** 周期加成（百分数，负＝缩短）；产量植入体为 0 */
  durationPercent: number;
  slot: number | undefined;
}

export function parseImplant(typeID: number, dogma: DogmaLike | undefined): MiningImplant | undefined {
  const yieldPercent = attributeOf(dogma, ATTR.yieldBonus) ?? 0;
  const durationPercent = attributeOf(dogma, ATTR.iceDurationBonus) ?? 0;
  if (!yieldPercent && !durationPercent) return undefined;
  return { typeID, yieldPercent, durationPercent, slot: attributeOf(dogma, 331) };
}

/** 指挥爆发：沿用采集工具的口径（Optimization −15% 周期；强度倍数手填，默认 1，估算） */
export const MINING_BURSTS: readonly BurstId[] = ['none', 'optimization'];
export const burstDurationPercents = (burst: BurstId, strength: number): number[] =>
  burstPercents(burst, strength).durationPercents;
