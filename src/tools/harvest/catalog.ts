/**
 * 把 SDE 的 typeDogma 解析成采集引擎要用的数据（纯函数，可单测）。
 * 舰船加成的来源是各舰船 effect 的 modifierInfo（LocationRequiredSkillModifier，
 * 作用于 Gas Cloud Harvesting 相关模块，operation 6 = postPercent）；这里只登记“哪个属性对应哪个技能”。
 */
import {
  GAS_CLOUD_HARVESTING_SKILL_ID,
  type HarvestModule,
  type HarvestModuleKind,
} from './engine';

export interface DogmaLike {
  dogmaAttributes: { attributeID: number; value: number }[];
  /** 舰船挂的 effect；缺省（旧数据 / 测试夹具）时不按 effect 过滤加成 */
  dogmaEffects?: { effectID: number }[];
}

export const ATTR = {
  /** 采集量（m³/周期） */
  amount: 77,
  /** 周期（毫秒） */
  duration: 73,
  /** 所需技能等级（requiredSkill1Level） */
  requiredLevel: 277,
  /** 高槽数 */
  hiSlots: 14,
  /** 剩余炮台数 */
  turretSlots: 102,
  /** 舰船的采矿舱容量 */
  miningHold: 1556,
  /** 植入体的周期加成 */
  durationBonus: 66,
  wasteMultiplier: 3153,
  wasteProbability: 3154,
} as const;

export const SCOOP_GROUP_ID = 737;
export const HARVESTER_GROUP_ID = 4138;
/** 气云（可采集的云团）物品组 */
export const GAS_CLOUD_GROUP_ID = 711;

/** 技能 typeID */
export const SKILL = {
  gasCloudHarvesting: GAS_CLOUD_HARVESTING_SKILL_ID,
  miningFrigate: 32918,
  miningBarge: 17940,
  exhumers: 22551,
  miningDestroyer: 89241,
} as const;

export const attributeOf = (
  dogma: DogmaLike | undefined,
  attributeID: number,
): number | undefined =>
  dogma?.dogmaAttributes.find((entry) => entry.attributeID === attributeID)?.value;

/** 采集模块；没有采集量或周期（例如深渊模块的基础类型）返回 undefined */
export function parseModule(
  typeID: number,
  groupID: number,
  dogma: DogmaLike | undefined,
): HarvestModule | undefined {
  const kind: HarvestModuleKind | undefined =
    groupID === SCOOP_GROUP_ID ? 'scoop' : groupID === HARVESTER_GROUP_ID ? 'harvester' : undefined;
  const amount = attributeOf(dogma, ATTR.amount);
  const durationMs = attributeOf(dogma, ATTR.duration);
  if (!kind || !amount || !durationMs) return undefined;
  return {
    typeID,
    kind,
    amount,
    durationMs,
    wasteMultiplier: attributeOf(dogma, ATTR.wasteMultiplier) ?? 0,
    wasteProbability: attributeOf(dogma, ATTR.wasteProbability) ?? 0,
    requiredLevel: attributeOf(dogma, ATTR.requiredLevel) ?? 1,
  };
}

/** 舰船上与气云采集有关的加成属性：skillID 有值＝每级技能一份，没有＝角色加成（固定） */
export interface ShipBonusDef {
  attributeID: number;
  kind: 'yield' | 'duration';
  skillID?: number;
  /**
   * 属性是“槽位名”（shipBonusOreDestroyer3），不同舰船上的用途不同；填了 effectID 时，
   * 只有舰船真的挂着这个 effect 才算采气加成（Outrider 的 5822 是护盾抗性，没有 effect 12331）。
   */
  effectID?: number;
}

export const SHIP_BONUS_DEFS: readonly ShipBonusDef[] = [
  // 注意：新增属性时同步加到 scripts/sdeLists.mjs 的 LIST_ATTRIBUTES，清单索引才会收录带它的舰船
  // Venture / Prospect 系：Mining Frigate 每级缩短周期；角色加成 +100% 采集量
  { attributeID: 3237, kind: 'duration', skillID: SKILL.miningFrigate },
  { attributeID: 3239, kind: 'yield' },
  // 采矿驳船 / 采掘者：Mining Barge、Exhumers 每级缩短周期；驳船角色加成缩短周期
  { attributeID: 3183, kind: 'duration', skillID: SKILL.miningBarge },
  { attributeID: 3226, kind: 'duration', skillID: SKILL.exhumers },
  { attributeID: 3225, kind: 'duration' },
  // Pioneer 系（采矿驱逐舰）：Mining Destroyer 每级缩短周期；角色加成缩短周期
  { attributeID: 5822, kind: 'duration', skillID: SKILL.miningDestroyer, effectID: 12331 },
  { attributeID: 5952, kind: 'duration', effectID: 12557 },
];

/** 用来在 SDE 里挑出采气舰船的属性：上面登记的全部舰船加成 */
export const GAS_SHIP_ATTRIBUTES: readonly number[] = SHIP_BONUS_DEFS.map((def) => def.attributeID);

/**
 * 可以用来采气的舰船：运行时以 SDE 为准（读 lists.json 里带 GAS_SHIP_ATTRIBUTES 的已发布物品，
 * 并要求至少一个加成的正负号合理，见 hasPlausibleGasBonus）；这份写死清单只作后备
 * （其他有炮台的船也能装 Scoop，但没有加成）。
 */
export const GAS_SHIP_IDS: readonly number[] = [
  32880, // Venture
  89648, // Venture Consortium Issue
  33697, // Prospect
  89240, // Pioneer
  89647, // Pioneer Consortium Issue
  89649, // Outrider
  17480, // Procurer
  17478, // Retriever
  17476, // Covetor
  22546, // Skiff
  22548, // Mackinaw
  22544, // Hulk
];

export interface ShipBonus extends ShipBonusDef {
  /** SDE 里的原始数值（每级或固定，单位百分数） */
  value: number;
}

/**
 * SDE 里同一个属性在不同舰船上含义可能不同（Perseverance 的 5822 是 +20 的另一种加成，Outrider 的 5822 是护盾抗性，都不是采气周期；parseShip 已按 effect 过滤）。
 * 采气周期加成必须是负数（缩短），采集量加成必须是正数；一个合理的加成都没有的舰船不当作采气船。
 */
export const hasPlausibleGasBonus = (ship: Pick<HarvestShip, 'bonuses'>): boolean =>
  ship.bonuses.some((bonus) => (bonus.kind === 'yield' ? bonus.value > 0 : bonus.value < 0));

export interface HarvestShip {
  typeID: number;
  hiSlots: number | undefined;
  /** 炮台数；Scoop 要炮台，Harvester 只要高槽 */
  turretSlots: number | undefined;
  /** 采矿舱容量（m³） */
  miningHold: number | undefined;
  bonuses: ShipBonus[];
}

export function parseShip(typeID: number, dogma: DogmaLike | undefined): HarvestShip {
  const bonuses: ShipBonus[] = [];
  for (const def of SHIP_BONUS_DEFS) {
    if (
      def.effectID !== undefined &&
      dogma?.dogmaEffects &&
      !dogma.dogmaEffects.some((e) => e.effectID === def.effectID)
    )
      continue;
    const value = attributeOf(dogma, def.attributeID);
    if (value !== undefined && value !== 0) bonuses.push({ ...def, value });
  }
  return {
    typeID,
    hiSlots: attributeOf(dogma, ATTR.hiSlots),
    turretSlots: attributeOf(dogma, ATTR.turretSlots),
    miningHold: attributeOf(dogma, ATTR.miningHold),
    bonuses,
  };
}

/** 某艘船在给定技能等级下的采集量/周期加成（百分数列表，直接交给引擎） */
export function shipPercents(
  ship: Pick<HarvestShip, 'bonuses'> | undefined,
  skillLevel: (skillID: number | undefined) => number,
): { yieldPercents: number[]; durationPercents: number[] } {
  const yieldPercents: number[] = [];
  const durationPercents: number[] = [];
  for (const bonus of ship?.bonuses ?? []) {
    const value =
      bonus.skillID === undefined ? bonus.value : bonus.value * skillLevel(bonus.skillID);
    if (value === 0) continue;
    (bonus.kind === 'yield' ? yieldPercents : durationPercents).push(value);
  }
  return { yieldPercents, durationPercents };
}

/**
 * 采气植入体：运行时读 SDE 里 Cyber Resource Processing 组（RESOURCE_IMPLANT_GROUP_ID）带周期加成 66 的物品；
 * 这份写死清单（Eifyr and Co. 'Alchemist' Gas Harvesting GH-801 / 803 / 805，槽位 8）只作后备。
 */
export const GAS_IMPLANT_IDS: readonly number[] = [27240, 27238, 27239];

/** Cyber Resource Processing（与 mining/catalog.ts 的 RESOURCE_IMPLANT_GROUP_ID 同一个组） */
export const GAS_IMPLANT_GROUP_ID = 1229;

/** 植入体的周期加成（百分数，负数＝缩短） */
export const implantDurationPercent = (dogma: DogmaLike | undefined): number =>
  attributeOf(dogma, ATTR.durationBonus) ?? 0;

/**
 * 指挥爆发（Mining Foreman Burst）。基础数值取自 SDE 爆发弹药的 warfareBuff 倍数：
 * Optimization −15% 周期；Efficiency 对残渣概率 −15%。
 * 实际强度还受舰船/技能放大，用 `burstStrength` 倍数手动调整，默认 1（未放大，估算）。
 */
export type BurstId = 'none' | 'optimization' | 'efficiency';

export const BURST_BASE: Record<Exclude<BurstId, 'none'>, { duration?: number; waste?: number }> = {
  optimization: { duration: -15 },
  efficiency: { waste: -15 },
};

export function burstPercents(
  burst: BurstId,
  strength: number,
): { durationPercents: number[]; wasteProbabilityPercents: number[] } {
  if (burst === 'none') return { durationPercents: [], wasteProbabilityPercents: [] };
  const base = BURST_BASE[burst];
  const scale = Number.isFinite(strength) && strength > 0 ? strength : 1;
  return {
    durationPercents: base.duration ? [base.duration * scale] : [],
    wasteProbabilityPercents: base.waste ? [base.waste * scale] : [],
  };
}
