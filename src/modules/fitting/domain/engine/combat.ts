import type { Calculation, Fit as EsfFit, Source } from '@eveshipfit/dogma-engine';
import type { MissileFlight } from '../approachMotion';
import {
  modifiersOf,
  PROPULSION_EFFECT,
  type AttributeCorrection,
  type Modifier,
} from './attributeCorrections';
import { FIGHTER_MISSILES, shotsPerClip } from './dpsCorrections';

/**
 * 伤害图要用的装配数据：每件武器的伤害、周期和应用参数，对目标的停滞、标记，以及自己当目标时的抗性、
 * 速度和信号半径。在 Worker 里算好一次，画图时只用这些数，不再调用引擎（公式见 damageGraph.ts）。
 */

/** 电磁、热能、动能、爆炸 */
export type DamageVector = [number, number, number, number];

export type WeaponKind =
  | 'turret'
  | 'vorton'
  | 'missile'
  | 'smartbomb'
  | 'bomb'
  | 'guidedBomb'
  | 'doomsday'
  | 'breacher'
  | 'drone'
  | 'fighter';

export interface CombatWeapon {
  kind: WeaponKind;
  typeID: number;
  /** 一次齐射的伤害（满充能；无人机、舰载机是整组） */
  volley: DamageVector;
  /** 周期、周期后的强制等待、换弹时间（毫秒） */
  cycle: number;
  delay: number;
  reload: number;
  /** 几个周期后换弹；不用换弹的不写 */
  shots?: number;
  /** 一个周期里分几次打出：次数、间隔和第一次的延迟（毫秒） */
  ticks: { count: number; interval: number; delay: number };
  /** 三神裔武器的充能：上限和每周期增加多少 */
  spool?: { max: number; step: number };
  optimal: number;
  falloff: number;
  tracking: number;
  /** 炮台的信号分辨率；末日武器打满伤害需要的信号半径 */
  signature: number;
  explosionRadius: number;
  explosionVelocity: number;
  reductionFactor: number;
  /** 导弹的两档射程和飞到远的那一档的概率（飞行时间不是整秒时按概率取整） */
  flight?: MissileFlight & { near: number; far: number; chance: number };
  /** 不需要锁定（自动索敌导弹、立体炸弹、炸弹、范围末日） */
  lockless: boolean;
  /** 泰坦的单体末日只能打旗舰 */
  capitalOnly: boolean;
  blastRadius: number;
  /** 无人机、舰载机自己的速度和半径 */
  speed: number;
  radius: number;
  /** 目标身上哪个属性会降低这种伤害 */
  resistAttribute?: number;
  /** 舰载机：同一中队的几种攻击编号相同，一起回舰补给 */
  squadron?: number;
  /** 突破舱：每秒伤害的上限和占目标总血量的比例 */
  breach?: { absolute: number; relative: number; seconds: number };
}

/** 停滞网、目标标记这类对目标的影响 */
export interface CombatProjector {
  /** 百分比 */
  boost: number;
  optimal: number;
  falloff: number;
  /** 无人机、舰载机发出的带上速度和半径 */
  mobile?: { speed: number; radius: number; drone: boolean };
}

/** 目标的一个属性和它的修正来源，用来加上停滞、标记后重新计算叠加惩罚 */
export interface CombatChain {
  value: number;
  base: number;
  modifiers: Modifier[];
  /** 被扰频后的修正来源（微曲关闭） */
  scrambled: Modifier[];
}

type Layer = 'shield' | 'armor' | 'hull';

export interface CombatProfile {
  shipTypeID: number;
  radius: number;
  lockRange: number;
  droneRange: number;
  weapons: CombatWeapon[];
  webs: CombatProjector[];
  painters: CombatProjector[];
  /** 能关掉微曲的扰频最远多远 */
  scramRange?: number;
  speed: CombatChain;
  signature: CombatChain;
  /** 各层的抗性（0–1） */
  resists: Record<Layer, DamageVector>;
  hp: Record<Layer, number>;
  /** 每秒维修量，和自动选择抗性层有关 */
  repairs: Record<Layer | 'passive', number>;
  webResistance: number;
  paintResistance: number;
  /** 不受敌对效果影响（例如攻城状态） */
  immune: boolean;
  capital: boolean;
  /** 会降低特定伤害的属性：属性编号 → 倍率 */
  damageResistance: Record<number, number>;
}

const A = {
  mass: 4,
  speedFactor: 20,
  maxVelocity: 37,
  speed: 51,
  maxRange: 54,
  damageMultiplier: 64,
  agility: 70,
  duration: 73,
  maxTargetRange: 76,
  empFieldRange: 99,
  warpScrambleRange: 103,
  explosionRange: 107,
  falloff: 158,
  tracking: 160,
  radius: 162,
  explosionDelay: 281,
  droneControlRange: 458,
  signatureRadius: 552,
  signatureRadiusBonus: 554,
  optimalSigRadius: 620,
  chargeGroup: 604,
  explosionVelocity: 653,
  explosionRadius: 654,
  reactivationDelay: 669,
  massAddition: 796,
  /** 只有跃迁扰断力场发生器带这个属性 */
  massBonusPercentage: 1131,
  disallowOffensive: 872,
  reductionFactor: 1353,
  blockedStrength: 1350,
  reloadTime: 1795,
  damageDelay: 1839,
  falloffEffectiveness: 2044,
  paintResistance: 2114,
  webResistance: 2115,
  doomsdayWarning: 2262,
  doomsdayDuration: 2264,
  doomsdayCycle: 2265,
  doomsdayRange: 2279,
  squadronRole: 2270,
  refuelTime: 2426,
  fofRange: 2700,
  spoolStep: 2733,
  spoolMax: 2734,
  breachDuration: 5735,
  breachAbsolute: 5736,
  breachRelative: 5737,
  breachResistance: 6255,
} as const;

/** 电磁、热能、动能、爆炸 */
const DAMAGE = [114, 118, 117, 116] as const;
const RESONANCE: Record<Layer, readonly [number, number, number, number]> = {
  shield: [271, 274, 273, 272],
  armor: [267, 270, 269, 268],
  hull: [113, 110, 109, 111],
};
/** SDE 里信号半径属性的默认值，单体末日没有写自己的数值 */
const DEFAULT_SIGNATURE = 100;
/** 防御导弹的分组 */
const DEFENDER_MISSILES = 88;
/** 会降低特定伤害的属性（反舰载机导弹、反旗舰导弹、突破舱）；舰船没写数值时用 SDE 的默认值 */
const DAMAGE_RESISTANCE: Record<number, number> = {
  2189: 0.05,
  2244: 0.1,
  [A.breachResistance]: 1,
};
const CAPITAL_SHIPS_SKILL = 20533;
/** 物品需要的技能 */
const REQUIRED_SKILLS = [182, 183, 184, 1285, 1289, 1290];

/** 舰载机的两种攻击 */
const FIGHTER_ATTACKS = [
  {
    // 主攻击
    damage: [2227, 2228, 2229, 2230],
    multiplier: 2226,
    duration: 2233,
    optimal: 2236,
    falloff: 2237,
    explosionRadius: 2234,
    explosionVelocity: 2235,
    factor: 2231,
    sensitivity: 2232,
    resistID: undefined,
    limited: false,
  },
  {
    // 导弹齐射
    damage: [2131, 2132, 2133, 2134],
    multiplier: 2130,
    duration: 2182,
    optimal: 2149,
    falloff: undefined,
    explosionRadius: 2125,
    explosionVelocity: 2126,
    factor: 2127,
    sensitivity: 2128,
    resistID: 2170,
    limited: true,
  },
] as const;
const FIGHTER_WEB = { boost: 2184, optimal: 2186, falloff: 2187 } as const;

/** 投射到目标身上的效果（停滞网、目标标记；含建筑和无人机的版本） */
const WEB_EFFECTS = new Set([6426, 6682, 6690]);
const PAINT_EFFECTS = new Set([6425, 6683, 6692]);
const AOE_WEB_EFFECT = 6476;
const AOE_PAINT_EFFECT = 6478;
const SCRAM_EFFECTS = new Set([5934, 6222]);
/** 微型跃迁推进器、跳跃力场发生器 */
const MJD_EFFECTS = new Set([4921, 6208]);

type Attributes = Map<number, { base: number; value: number }>;
const RUNNING = new Set(['active', 'overload']);
const MODULE_RACKS = new Set(['high', 'medium', 'low']);
const NO_TICKS = { count: 1, interval: 0, delay: 0 };

const scaled = (vector: DamageVector, factor: number): DamageVector =>
  vector.map((value) => value * factor) as DamageVector;
const total = (vector: DamageVector): number => vector.reduce((sum, value) => sum + value, 0);

/** 导弹在给定的整秒飞行时间里能飞多远：加速段按平均半速算 */
function flightDistance(velocity: number, mass: number, agility: number, seconds: number): number {
  const accelerating = Math.min(seconds, (mass * agility) / 1_000_000);
  return (velocity / 2) * accelerating + velocity * (seconds - accelerating);
}

/** 导弹射程（舰船表面到目标表面）：飞行时间按舰船半径延长，不足一秒的部分变成多飞一秒的概率 */
function missileFlight(
  charge: Attributes,
  shipRadius: number,
  fof: boolean,
): CombatWeapon['flight'] {
  const value = (id: number) => charge.get(id)?.value ?? 0;
  const velocity = value(A.maxVelocity);
  if (velocity <= 0) {
    return undefined;
  }
  const seconds = Number((value(A.explosionDelay) / 1000 + shipRadius / velocity).toPrecision(9));
  const limit = fof ? value(A.fofRange) : 0;
  const range = (time: number): number => {
    const distance = flightDistance(velocity, value(A.mass), value(A.agility), time);
    return Math.max(0, (limit > 0 ? Math.min(distance, limit) : distance) - shipRadius);
  };
  const near = Math.floor(seconds);
  return {
    near: range(near),
    far: range(Math.ceil(seconds)),
    chance: seconds - near,
    velocity,
    ramp: (value(A.mass) * value(A.agility)) / 1_000_000,
    seconds,
    ...(limit > 0 ? { limit } : {}),
  };
}

export interface CombatInput {
  fit: EsfFit;
  /** 带来源的计算结果 */
  calculation: Calculation;
  correction: AttributeCorrection;
  /** 伤害持续期间每个目标只受一次伤害的末日武器 */
  singleHit: ReadonlySet<number>;
  /** 补正后的舰船属性 */
  shipAttribute: (id: number) => number;
  repairs: CombatProfile['repairs'];
  isStructure: boolean;
}

export function combatProfile(input: CombatInput): CombatProfile {
  const { fit, calculation, correction, singleHit, shipAttribute: ship, isStructure } = input;
  const shipRadius = ship(A.radius);
  const weapons: CombatWeapon[] = [];
  const webs: CombatProjector[] = [];
  const painters: CombatProjector[] = [];
  let scramRange: number | undefined;

  fit.items.forEach((item, index) => {
    const result = calculation.items[index];
    const attributes = result?.attributes;
    if (!attributes || item.state === 'offline') {
      return;
    }
    const value = (id: number): number => attributes.get(id)?.value ?? 0;
    const quantity = item.quantity ?? 1;
    const base = {
      typeID: item.type_id,
      delay: 0,
      reload: 0,
      ticks: NO_TICKS,
      optimal: value(A.maxRange),
      falloff: value(A.falloffEffectiveness) || value(A.falloff),
      tracking: 0,
      signature: 0,
      explosionRadius: 0,
      explosionVelocity: 0,
      reductionFactor: 0,
      lockless: false,
      capitalOnly: false,
      blastRadius: 0,
      speed: 0,
      radius: 0,
    };

    if (item.slot.type === 'drone_bay') {
      const volley = scaled(
        DAMAGE.map(value) as DamageVector,
        (value(A.damageMultiplier) || 1) * quantity,
      );
      const cycle = value(A.speed);
      if (total(volley) > 0 && cycle > 0) {
        weapons.push({
          ...base,
          kind: 'drone',
          volley,
          cycle,
          // 无人机先读失准范围，和装备相反
          falloff: value(A.falloff) || value(A.falloffEffectiveness),
          tracking: value(A.tracking),
          signature: value(A.optimalSigRadius),
          speed: value(A.maxVelocity),
          radius: value(A.radius),
        });
      }
      return;
    }

    if (item.slot.type === 'fighter_tube') {
      const rule = FIGHTER_MISSILES[value(A.squadronRole)];
      const mobile = { speed: value(A.maxVelocity), radius: value(A.radius) };
      for (const attack of FIGHTER_ATTACKS) {
        const volley = scaled(
          attack.damage.map(value) as DamageVector,
          (value(attack.multiplier) || 1) * quantity,
        );
        const cycle = value(attack.duration);
        if (total(volley) <= 0 || cycle <= 0) {
          continue;
        }
        const resistAttribute = attack.resistID ? value(attack.resistID) : 0;
        weapons.push({
          ...base,
          ...mobile,
          kind: 'fighter',
          squadron: index,
          volley,
          cycle,
          optimal: value(attack.optimal),
          falloff: attack.falloff ? value(attack.falloff) : 0,
          explosionRadius: value(attack.explosionRadius),
          explosionVelocity: value(attack.explosionVelocity),
          reductionFactor: Math.log(value(attack.factor)) / Math.log(value(attack.sensitivity)),
          ...(attack.limited && rule
            ? {
                shots: rule.shots,
                reload: value(A.refuelTime) + rule.rearmPerShot * rule.shots,
              }
            : {}),
          ...(resistAttribute ? { resistAttribute } : {}),
        });
      }
      if (value(FIGHTER_WEB.boost) !== 0) {
        webs.push({
          boost: value(FIGHTER_WEB.boost) * quantity,
          optimal: value(FIGHTER_WEB.optimal),
          falloff: value(FIGHTER_WEB.falloff),
          mobile: { ...mobile, drone: false },
        });
      }
      return;
    }

    if (!MODULE_RACKS.has(item.slot.type) || !RUNNING.has(result.state)) {
      return;
    }
    const charge = result.charge?.attributes;
    const loaded = (id: number): number => charge?.get(id)?.value ?? 0;
    const adjusted = correction.weapons.get(index);
    const cycle = Math.max(adjusted?.speed ?? value(A.speed), value(A.duration));
    if (cycle <= 0) {
      return;
    }
    const common = {
      ...base,
      cycle,
      delay: value(A.reactivationDelay),
      reload: value(A.reloadTime),
      shots: shotsPerClip(attributes, charge),
    };

    if (loaded(A.breachAbsolute) > 0) {
      weapons.push({
        ...common,
        kind: 'breacher',
        volley: [0, 0, 0, 0],
        flight: missileFlight(charge!, shipRadius, false),
        breach: {
          absolute: loaded(A.breachAbsolute),
          relative: loaded(A.breachRelative) / 100,
          seconds: loaded(A.breachDuration) / 1000,
        },
      });
      return;
    }

    const spoolMax = value(A.spoolStep) > 0 ? value(A.spoolMax) : 0;
    const volley = scaled(
      DAMAGE.map(charge ? loaded : value) as DamageVector,
      (value(A.damageMultiplier) || 1) * (adjusted?.damage ?? 1) * (1 + spoolMax),
    );
    // 防御导弹只拦截炸弹，打不到舰船
    if (total(volley) <= 0 || value(A.chargeGroup) === DEFENDER_MISSILES) {
      return;
    }
    const spool = spoolMax > 0 ? { spool: { max: spoolMax, step: value(A.spoolStep) } } : {};
    const weapon = { ...common, ...spool, volley };
    const isDoomsday =
      attributes.has(A.damageDelay) ||
      attributes.has(A.doomsdayDuration) ||
      attributes.has(A.doomsdayWarning);
    if (isDoomsday) {
      const lasting = value(A.doomsdayDuration);
      const interval = value(A.doomsdayCycle);
      const single = attributes.has(A.damageDelay);
      weapons.push({
        ...weapon,
        kind: 'doomsday',
        signature: attributes.get(A.signatureRadius)?.value ?? DEFAULT_SIGNATURE,
        ticks: {
          count:
            lasting > 0 && interval > 0 && !singleHit.has(item.type_id)
              ? Math.floor(lasting / interval + 1e-6)
              : 1,
          interval,
          delay: single ? value(A.damageDelay) : value(A.doomsdayWarning),
        },
        lockless: !single,
        capitalOnly: single && !isStructure,
      });
    } else if (value(A.explosionVelocity) > 0) {
      weapons.push({
        ...weapon,
        kind: 'vorton',
        explosionRadius: value(A.explosionRadius),
        explosionVelocity: value(A.explosionVelocity),
        reductionFactor: value(A.reductionFactor),
      });
    } else if (value(A.tracking) > 0) {
      weapons.push({
        ...weapon,
        kind: 'turret',
        tracking: value(A.tracking),
        signature: value(A.optimalSigRadius),
      });
    } else if (charge && loaded(A.explosionVelocity) > 0 && loaded(A.explosionRange) <= 0) {
      const fof = charge.has(A.fofRange);
      weapons.push({
        ...weapon,
        kind: 'missile',
        flight: missileFlight(charge, shipRadius, fof),
        explosionRadius: loaded(A.explosionRadius),
        explosionVelocity: loaded(A.explosionVelocity),
        reductionFactor: loaded(A.reductionFactor),
        lockless: fof,
      });
    } else if (charge) {
      const flight = missileFlight(charge, shipRadius, false);
      weapons.push({
        ...weapon,
        kind: isStructure ? 'guidedBomb' : 'bomb',
        optimal:
          value(A.maxRange) ||
          (flight ? flight.near * (1 - flight.chance) + flight.far * flight.chance : 0),
        explosionRadius: loaded(A.explosionRadius),
        blastRadius: loaded(A.explosionRange),
        lockless: !isStructure,
      });
    } else if (value(A.empFieldRange) > 0) {
      weapons.push({
        ...weapon,
        kind: 'smartbomb',
        optimal: value(A.maxRange) || value(A.empFieldRange),
        lockless: true,
      });
    }
  });

  // 停滞网、目标标记、扰频：引擎列出了投射到别人身上的所有效果
  for (const effect of calculation.outgoing?.effects ?? []) {
    const source = effect.attributes;
    const value = (id: number): number =>
      (source instanceof Map ? source.get(id) : source?.[id]) ?? 0;
    const id = effect.effect_id;
    const isWeb = WEB_EFFECTS.has(id) || id === AOE_WEB_EFFECT;
    if (isWeb || PAINT_EFFECTS.has(id) || id === AOE_PAINT_EFFECT) {
      const area = id === AOE_WEB_EFFECT || id === AOE_PAINT_EFFECT ? value(A.doomsdayRange) : 0;
      const launched = fit.items.findIndex(
        (item) => item.slot.type === 'drone_bay' && item.type_id === effect.type_id,
      );
      const drone = calculation.items[launched]?.attributes;
      const projector: CombatProjector = {
        boost: value(isWeb ? A.speedFactor : A.signatureRadiusBonus),
        optimal: Math.max(0, value(A.maxRange) + area),
        falloff: value(A.falloffEffectiveness) || value(A.falloff),
        ...(drone
          ? {
              mobile: {
                speed: drone.get(A.maxVelocity)?.value ?? 0,
                radius: drone.get(A.radius)?.value ?? 0,
                drone: true,
              },
            }
          : {}),
      };
      for (let count = effect.quantity ?? 1; count > 0; count--) {
        (isWeb ? webs : painters).push(projector);
      }
    } else if (SCRAM_EFFECTS.has(id) && value(A.blockedStrength) > 0) {
      scramRange = Math.max(scramRange ?? 0, value(A.maxRange));
    }
  }
  // 跃迁扰断力场发生器装上聚焦脚本后也能扰频
  fit.items.forEach((item, index) => {
    const result = calculation.items[index];
    if (
      item.charge &&
      MODULE_RACKS.has(item.slot.type) &&
      result &&
      RUNNING.has(result.state) &&
      result.attributes.has(A.massBonusPercentage)
    ) {
      const range =
        result.attributes.get(A.maxRange)?.value ||
        result.attributes.get(A.warpScrambleRange)?.value ||
        0;
      scramRange = Math.max(scramRange ?? 0, range);
    }
  });

  const chain = (attribute: number): CombatChain => {
    const current = calculation.ship.attributes.get(attribute);
    const sources = current?.sources ?? [];
    const isMwd = (index: number): boolean => {
      const attributes = calculation.items[index]?.attributes;
      return Boolean(
        attributes?.has(A.massAddition) && (attributes.get(A.signatureRadiusBonus)?.value ?? 0) > 0,
      );
    };
    const mwdRunning = fit.items.some(
      (item, index) =>
        item.slot.type === 'medium' && RUNNING.has(calculation.items[index]!.state) && isMwd(index),
    );
    const blocked = (source: Source): boolean =>
      (source.effect_id === PROPULSION_EFFECT && mwdRunning) ||
      MJD_EFFECTS.has(source.effect_id ?? 0) ||
      (source.from.type === 'item' && isMwd(source.from.index));
    const read = (list: Source[]): Modifier[] =>
      list.flatMap((source) =>
        // 推进模块的速度加成实际是相乘，和其他百分比加成分开算叠加惩罚
        source.effect_id === PROPULSION_EFFECT
          ? [{ operator: 'post_mul' as const, value: 1 + source.value / 100, penalized: true }]
          : modifiersOf([source], (own) => MJD_EFFECTS.has(own.effect_id ?? 0)),
      );
    return {
      value: ship(attribute),
      base: current?.base ?? 0,
      modifiers: read(sources),
      scrambled: read(sources.filter((source) => !blocked(source))),
    };
  };

  const layer = (name: Layer): DamageVector =>
    RESONANCE[name].map((id) => 1 - ship(id)) as DamageVector;
  const own = (id: number, fallback: number): number =>
    calculation.ship.attributes.get(id)?.value ?? fallback;

  return {
    shipTypeID: fit.ship.type_id,
    radius: shipRadius,
    lockRange: ship(A.maxTargetRange),
    droneRange: calculation.character.attributes.get(A.droneControlRange)?.value ?? 0,
    weapons,
    webs,
    painters,
    ...(scramRange === undefined ? {} : { scramRange }),
    speed: chain(A.maxVelocity),
    signature: chain(A.signatureRadius),
    resists: { shield: layer('shield'), armor: layer('armor'), hull: layer('hull') },
    hp: { shield: ship(263), armor: ship(265), hull: ship(9) },
    repairs: input.repairs,
    webResistance: own(A.webResistance, 1),
    paintResistance: own(A.paintResistance, 1),
    immune: own(A.disallowOffensive, 0) > 0,
    capital: REQUIRED_SKILLS.some((id) => own(id, 0) === CAPITAL_SHIPS_SKILL),
    damageResistance: Object.fromEntries(
      Object.entries(DAMAGE_RESISTANCE).map(([id, fallback]) => [id, own(Number(id), fallback)]),
    ),
  };
}
