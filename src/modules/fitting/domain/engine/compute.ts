import type {
  Calculation,
  DamageProfile,
  Fit as EsfFit,
  Violation,
} from '@eveshipfit/dogma-engine';
import { allocateDrones, allocateFighters, type FighterClass, type LaunchLimits } from '../launch';
import {
  droneStacks,
  fighterStacks,
  normalizeBays,
  overSlots,
  stackKey,
  stripOffline,
  type RackKind,
} from '../model';
import {
  applyActiveDrones,
  applyActiveFighters,
  applyBoosterSideEffects,
  calculateFit,
  readStats,
  resetDroneStates,
  type FitStats,
} from './esf';
import {
  correctAttributes,
  needsAttributeCorrection,
  NO_ATTRIBUTE_CORRECTION,
} from './attributeCorrections';
import { capacitorDrains, capacitorOf } from './capacitorSimulation';
import { combatProfile, type CombatProfile } from './combat';
import { correctDps } from './dpsCorrections';
import { skillImpact, type AffectingSkill } from './skillImpact';
import { moduleColumns, shipHeat } from './moduleColumns';
import { esfAttribute } from './esfAttributes';
import { neutDrains, readThreatened, type Threat, type Threatened } from './threat';
import { securityBlocked, structureStats } from './structure';

/** 一次完整的装配计算（Worker 里运行；测试直接调用） */

/** 舰船的高、中、低槽数量 */
const SLOT_ATTRIBUTES = { high: 14, medium: 13, low: 12 } as const;
const RACK_SLOTS = new Set<string>(Object.keys(SLOT_ATTRIBUTES));
/** 可同时控制的无人机数量（角色属性 maxActiveDrones，来自 Drones 技能） */
const MAX_ACTIVE_DRONES = 352;
/** 每架无人机占用的带宽 */
const DRONE_BANDWIDTH_USED = 1272;
/** 一个舰载机中队的最大架数 */
const SQUADRON_MAX_SIZE = 2215;
/** 舰船发射管数量 */
const FIGHTER_TUBES = 2216;
/** 舰船无人机带宽 */
const DRONE_BANDWIDTH = 1271;
/** 舰载机类别标记，和舰船对应类别的发射管数量 */
const FIGHTER_CLASSES: { name: FighterClass; flag: number; tubes: number }[] = [
  { name: 'light', flag: 2212, tubes: 2217 },
  { name: 'support', flag: 2213, tubes: 2218 },
  { name: 'heavy', flag: 2214, tubes: 2219 },
  { name: 'standupLight', flag: 2740, tubes: 2737 },
  { name: 'standupSupport', flag: 2741, tubes: 2738 },
  { name: 'standupHeavy', flag: 2742, tubes: 2739 },
];

/**
 * 校验结果。引擎的 `target.index` 指向送去计算的装备列表（去掉了离线装备、拆分了无人机），
 * 和界面上的装配对不上，所以在这里直接换成物品 typeID。
 */
export type FitViolation = Violation & { typeID?: number; chargeTypeID?: number };

export interface ComputeInput {
  /** 无人机 / 舰载机请求放出的架数（超限部分在这里裁掉） */
  drones?: { typeID: number; count: number; key?: string }[];
  fighters?: { typeID: number; count: number }[];
  boosterEffects?: { typeID: number; effects: number[] }[];
  /** 装在炮台硬点上的模块 typeID（电容模拟里同类炮台同时激活）；不给时按有没有跟踪速度判断 */
  turrets?: number[];
  /** 伤害持续期间每个目标只受一次伤害的末日武器 typeID（收割者，doomsdaySlash 效果） */
  singleHit?: number[];
  damageProfile?: DamageProfile;
  validate?: boolean;
  /** 正在被别人毁电；另外给出抵抗电子战和没电以后的数值 */
  threat?: Threat;
  /** 另外给出伤害图用的数据 */
  combat?: boolean;
  /** 另外找出影响这个槽位的装备的技能 */
  impact?: { slot: { kind: RackKind; index: number }; skillIDs: number[] };
}

export interface ComputeResult {
  stats: FitStats;
  violations: FitViolation[];
  limits: LaunchLimits;
  combat?: CombatProfile;
  threat?: Threatened;
  skills?: AffectingSkill[];
}

const MODULE_RACKS = new Set(['high', 'medium', 'low', 'rig', 'subsystem', 'service']);

/**
 * 送去计算的装配：去掉离线的物品（舱里的无人机 / 舰载机、关掉的植入体和增效剂等），
 * 但保留离线模块：有些模块离线时效果仍生效，其余效果在 attributeCorrections 里去掉。
 */
const forCalculation = (fit: EsfFit): EsfFit => ({
  ...fit,
  items: fit.items.filter((item) => item.state !== 'offline' || MODULE_RACKS.has(item.slot.type)),
});

const isBay = (type: string): boolean =>
  type === 'drone_bay' || type === 'fighter_bay' || type === 'fighter_tube';

/** 当前舰船（含子系统、技能）的放出限制、舱内每种无人机 / 舰载机的占用，和没有对应槽位的装备 */
function readLimits(fit: EsfFit): { limits: LaunchLimits; over: Set<string> } {
  const probe = stripOffline({
    ...fit,
    items: fit.items.map((item) =>
      isBay(item.slot.type) ? { ...item, state: 'online' as const } : item,
    ),
  });
  const calculation = calculateFit(probe, { validate: false });
  const droneBandwidth: Record<number, number> = {};
  const squadronSize: Record<number, number> = {};
  const fighterClass: Record<number, FighterClass> = {};
  probe.items.forEach((item, index) => {
    const attributes = calculation.items[index]?.attributes;
    if (item.slot.type === 'drone_bay') {
      droneBandwidth[item.type_id] = attributes?.get(DRONE_BANDWIDTH_USED)?.value ?? 0;
    } else if (item.slot.type === 'fighter_bay') {
      squadronSize[item.type_id] = attributes?.get(SQUADRON_MAX_SIZE)?.value ?? 1;
      const group = FIGHTER_CLASSES.find((entry) => attributes?.get(entry.flag)?.value);
      if (group) {
        fighterClass[item.type_id] = group.name;
      }
    }
  });
  const ship = (id: number): number => calculation.ship.attributes.get(id)?.value ?? 0;
  const over = overSlots(fit, {
    high: ship(SLOT_ATTRIBUTES.high),
    medium: ship(SLOT_ATTRIBUTES.medium),
    low: ship(SLOT_ATTRIBUTES.low),
  });
  const limits: LaunchLimits = {
    bandwidth: ship(DRONE_BANDWIDTH),
    maxDrones: calculation.character.attributes.get(MAX_ACTIVE_DRONES)?.value ?? 0,
    tubes: ship(FIGHTER_TUBES),
    droneBandwidth,
    squadronSize,
    classTubes: Object.fromEntries(
      FIGHTER_CLASSES.map((entry) => [entry.name, ship(entry.tubes)]),
    ) as LaunchLimits['classTubes'],
    fighterClass,
  };
  return { limits, over };
}

const describeViolations = (calculation: Calculation, calculated: EsfFit): FitViolation[] =>
  (calculation.violations ?? []).map((violation) => {
    const { target } = violation;
    if (target.type === 'ship') {
      return violation;
    }
    const item = calculated.items[target.index];
    return {
      ...violation,
      typeID: item?.type_id,
      chargeTypeID: target.type === 'charge' ? item?.charge?.type_id : undefined,
    };
  });

/** `source` 是已经 post_load 过、带角色技能和环境的装配 */
export function computeFit(source: EsfFit, input: ComputeInput = {}): ComputeResult {
  // post_load 会把舰载机放进发射管；先收回机库，放出数量以请求为准
  let fit = resetDroneStates(normalizeBays(source).fit);
  const first = readLimits(fit);
  const { over } = first;
  let { limits } = first;
  // 没有对应槽位的装备（T3 巡洋舰缺子系统）留在装配里，但和游戏一样完全不参与计算
  let slotViolations: Violation[] = [];
  if (over.size > 0) {
    if (input.validate ?? true) {
      slotViolations = (
        calculateFit(forCalculation(fit), { validate: true }).violations ?? []
      ).filter(({ rule }) => rule.type === 'slots' && RACK_SLOTS.has(rule.slot));
    }
    fit = {
      ...fit,
      items: fit.items.filter(
        ({ slot }) => !('index' in slot && over.has(`${slot.type}-${slot.index}`)),
      ),
    };
    ({ limits } = readLimits(fit));
  }
  const requested = (entries: { typeID: number; count: number; key?: string }[] | undefined) =>
    Object.fromEntries((entries ?? []).map((entry) => [stackKey(entry), entry.count]));

  const stacks = droneStacks(fit);
  const drones = allocateDrones(stacks, requested(input.drones), limits).counts;
  fit = applyActiveDrones(
    fit,
    stacks.map((stack) => ({
      typeID: stack.typeID,
      key: stack.key,
      count: drones[stackKey(stack)] ?? 0,
    })),
  );
  const fighters = allocateFighters(fighterStacks(fit), requested(input.fighters), limits).counts;
  fit = applyActiveFighters(
    fit,
    Object.entries(fighters).map(([typeID, count]) => ({
      typeID: Number(typeID),
      count,
      squadron: limits.squadronSize[Number(typeID)] ?? 1,
    })),
  );
  fit = applyBoosterSideEffects(fit, input.boosterEffects ?? []);

  let calculated = forCalculation(fit);
  let calculation = calculateFit(calculated, { validate: input.validate ?? true });
  const blocked = securityBlocked(calculated, calculation, source.environment?.security);
  if (blocked.size > 0) {
    calculated = {
      ...calculated,
      items: calculated.items.map((item, index) =>
        blocked.has(index) ? { ...item, state: 'offline' as const } : item,
      ),
    };
    calculation = calculateFit(calculated, { validate: input.validate ?? true });
  }
  const dps = correctDps(calculated, calculation, new Set(input.singleHit ?? []));
  const shipOverrides = new Map<number, number>();
  let corrected = NO_ATTRIBUTE_CORRECTION;
  const corrects = needsAttributeCorrection(calculated, calculation);
  const detailed =
    corrects || input.combat
      ? calculateFit(calculated, { validate: false, sources: true })
      : calculation;
  if (corrects) {
    corrected = correctAttributes(calculated, detailed);
    for (const [attribute, value] of corrected.ship) {
      shipOverrides.set(attribute, value);
    }
    dps.dps += corrected.dps;
    dps.dpsWithReload += corrected.dpsWithReload;
    dps.volley += corrected.volley;
  }
  // 电容按逐次激活模拟（含注电器换弹），替换引擎的连续平均值
  const shipAttribute = (id: number) =>
    shipOverrides.get(id) ?? calculation.ship.attributes.get(id)?.value;
  const turrets = input.turrets ? new Set(input.turrets) : undefined;
  const capacitor = capacitorOf(
    calculated,
    calculation,
    turrets,
    input.threat && neutDrains(input.threat, shipAttribute),
  );
  shipOverrides.set(esfAttribute('capacitorStablePercentage'), capacitor.percent);
  shipOverrides.set(esfAttribute('capacitorDepletesIn'), capacitor.depletesIn);
  const stats: FitStats = {
    ...readStats(calculation, input.damageProfile, dps, shipOverrides),
    modules: moduleColumns(calculated, calculation),
    heat: shipHeat(calculation),
    structure: structureStats(calculated, calculation, blocked),
  };
  /** 电容耗尽后：要用电的模块都停下，加的抗性也没有了 */
  const powerless = (): FitStats => {
    const idle = {
      ...calculated,
      items: calculated.items.map((item, index) =>
        capacitorDrains(
          { ...calculated, items: [item] },
          { ...calculation, items: [calculation.items[index]!] },
        ).some(({ need }) => need > 0)
          ? { ...item, state: 'online' as const }
          : item,
      ),
    };
    const settled = calculateFit(idle, { validate: false, sources: true });
    return readStats(
      settled,
      input.damageProfile,
      undefined,
      needsAttributeCorrection(idle, settled) ? correctAttributes(idle, settled).ship : undefined,
    );
  };
  return {
    stats,
    ...(input.threat
      ? {
          threat: readThreatened(shipAttribute, capacitor.stable ? undefined : powerless()),
        }
      : {}),
    violations: [...slotViolations, ...describeViolations(calculation, calculated)],
    limits,
    ...(input.impact
      ? { skills: skillImpact(calculated, input.impact.slot, input.impact.skillIDs) }
      : {}),
    ...(input.combat
      ? {
          combat: combatProfile({
            fit: calculated,
            calculation: detailed,
            correction: corrected,
            singleHit: new Set(input.singleHit ?? []),
            shipAttribute: (id) =>
              shipOverrides.get(id) ?? detailed.ship.attributes.get(id)?.value ?? 0,
            repairs: {
              shield: stats.repairs.shield.hp,
              armor: stats.repairs.armor.hp,
              hull: stats.repairs.hull.hp,
              passive: stats.repairs.passiveShield.hp,
            },
            isStructure: stats.structure !== undefined,
          }),
        }
      : {}),
  };
}
