import type {
  AttributeValue,
  Calculation,
  EffectOperator,
  Fit as EsfFit,
  Source,
} from '@eveshipfit/dogma-engine';
import { shotsPerClip } from './dpsCorrections';
import { esfAttribute } from './esfAttributes';

/**
 * 引擎缺失或叠加方式不同的几种效果，按 PyFa 的结果补正（对照见 pyfa.spec.ts）。
 * 这些效果在游戏里是写在代码里的，SDE 里没有对应的修正器，或者叠加规则和 SDE 推出来的不同：
 *
 * - 微型跳跃力场发生器（含旗舰版）：激活时信号半径按 signatureRadiusBonusPercent 放大，参与叠加惩罚。
 * - 跃迁扰断力场发生器（不装脚本时）：激活时信号半径按 signatureRadiusBonus 放大，不受叠加惩罚。
 * - 旗舰紧急结构增能器：激活时结构抗性按模块的 hull*DamageResonance 相乘，参与叠加惩罚。
 * - 侦察连接器（Entosis Link）：激活时四种扫描强度按 scan*StrengthPercent 放大，参与叠加惩罚。
 * - 微型跃迁推进器的信号半径加成不受叠加惩罚（引擎和推子等一起算了惩罚）。
 * - 攻城模块对武器的加成（伤害、射速）单独计算叠加惩罚，不和超载、伤害模块的加成排在一起。
 *
 * 做法：需要时让引擎附带每个属性的修正来源，按上述规则改动来源后重新计算属性值。
 */

const ATTRIBUTE = {
  damageMultiplier: 64,
  speed: 51,
  reloadTime: 1795,
  signatureRadius: 552,
  signatureRadiusBonus: 554,
  signatureRadiusBonusPercent: 973,
  /** 只有跃迁扰断力场发生器带这个属性（用来和同样带 signatureRadiusBonus 的标记仪、推子区分） */
  massBonusPercentage: 1131,
  siegeTurretDamageBonus: 2307,
  damageVolley: esfAttribute('damageVolley'),
  dps: esfAttribute('damagePerSecondWithoutReload'),
  dpsWithReload: esfAttribute('damagePerSecondWithReload'),
} as const;
/** 结构抗性：舰船属性 ← 模块上对应的乘数 */
const HULL_RESONANCE: [number, number][] = [
  [113, 974],
  [111, 975],
  [109, 976],
  [110, 977],
];
/** 扫描强度（雷达 / 光雷达 / 磁力 / 引力）：舰船属性 ← 模块上的百分比 */
const SENSOR_STRENGTH: [number, number][] = [
  [208, 1030],
  [209, 1028],
  [210, 1029],
  [211, 1027],
];
/** 弹药的四种伤害 */
const CHARGE_DAMAGE = [114, 116, 117, 118];
/** 微型跃迁推进器的信号半径效果 */
const MJD_SIGNATURE_EFFECT = 4921;
/** 攻城 / 工业核心模块的加成效果 */
const SIEGE_EFFECT = 6582;

interface Modifier {
  operator: EffectOperator;
  value: number;
  penalized: boolean;
}

const PENALTY_BASE = 2.67;
const ORDER: EffectOperator[] = [
  'pre_assign',
  'pre_mul',
  'pre_div',
  'mod_add',
  'mod_sub',
  'post_mul',
  'post_div',
  'post_percent',
  'post_assign',
];

/** 一个修正器换算成乘数减一（只对乘性操作有意义） */
function strength(modifier: Modifier): number {
  switch (modifier.operator) {
    case 'pre_mul':
    case 'post_mul':
      return modifier.value - 1;
    case 'pre_div':
    case 'post_div':
      return modifier.value === 0 ? 0 : 1 / modifier.value - 1;
    case 'post_percent':
      return modifier.value / 100;
    default:
      return 0;
  }
}

/** 同一种乘性操作的乘数：不受惩罚的直接相乘，受惩罚的按强度从大到小逐个衰减（加成和减益分开排） */
function multiply(modifiers: Modifier[]): number {
  let result = 1;
  const positive: number[] = [];
  const negative: number[] = [];
  for (const modifier of modifiers) {
    const value = strength(modifier);
    if (!modifier.penalized) {
      result *= 1 + value;
    } else if (value >= 0) {
      positive.push(value);
    } else {
      negative.push(value);
    }
  }
  for (const list of [positive, negative]) {
    list
      .sort((a, b) => Math.abs(b) - Math.abs(a))
      .forEach((value, index) => {
        result *= 1 + value * Math.exp(-((index / PENALTY_BASE) ** 2));
      });
  }
  return result;
}

/** 按修正器重新算一个属性的值（和引擎的顺序与叠加规则一致） */
export function evaluate(base: number, modifiers: Modifier[]): number {
  let value = base;
  for (const operator of ORDER) {
    const group = modifiers.filter((modifier) => modifier.operator === operator);
    if (group.length === 0) {
      continue;
    }
    switch (operator) {
      case 'pre_assign':
      case 'post_assign':
        value = group[group.length - 1]!.value;
        break;
      case 'mod_add':
        value += group.reduce((sum, modifier) => sum + modifier.value, 0);
        break;
      case 'mod_sub':
        value -= group.reduce((sum, modifier) => sum + modifier.value, 0);
        break;
      default:
        value *= multiply(group);
    }
  }
  return value;
}

/** 引擎给出的来源换成修正器；一个来源的 quantity 表示同样的修正有几份 */
export function modifiersOf(
  sources: Source[],
  unpenalize: (source: Source) => boolean = () => false,
): Modifier[] {
  return sources
    .filter((source) => source.applied)
    .flatMap((source) =>
      Array.from({ length: Math.max(1, source.quantity) }, () => ({
        operator: source.operator,
        value: source.value,
        penalized: source.penalty !== undefined && !unpenalize(source),
      })),
    );
}

const MODULE_RACKS = new Set(['high', 'medium', 'low']);
const isRunning = (state: string): boolean => state === 'active' || state === 'overload';

/** 装配里有没有需要补正的模块；有才让引擎附带来源再算一遍 */
export function needsAttributeCorrection(fit: EsfFit, calculation: Calculation): boolean {
  return fit.items.some((item, index) => {
    if (!MODULE_RACKS.has(item.slot.type) || !isRunning(item.state)) {
      return false;
    }
    const attributes = calculation.items[index]?.attributes;
    return [
      ATTRIBUTE.signatureRadiusBonusPercent,
      ATTRIBUTE.massBonusPercentage,
      ATTRIBUTE.siegeTurretDamageBonus,
      HULL_RESONANCE[0]![1],
      SENSOR_STRENGTH[0]![1],
    ].some((id) => attributes?.has(id));
  });
}

export interface AttributeCorrection {
  /** 补正后的舰船属性 */
  ship: Map<number, number>;
  /** 加到不计换弹 DPS、计入换弹 DPS、齐射上的量 */
  dps: number;
  dpsWithReload: number;
  volley: number;
}

/** `calculation` 必须带来源（calculate 的 sources 选项） */
export function correctAttributes(fit: EsfFit, calculation: Calculation): AttributeCorrection {
  const result: AttributeCorrection = { ship: new Map(), dps: 0, dpsWithReload: 0, volley: 0 };
  const ship = calculation.ship.attributes;
  const fromItem = (sources: Source[] | undefined, index: number): boolean =>
    (sources ?? []).some((source) => source.from.type === 'item' && source.from.index === index);

  const extra = new Map<number, Modifier[]>();
  const add = (attribute: number, modifier: Modifier) => {
    extra.set(attribute, [...(extra.get(attribute) ?? []), modifier]);
  };

  fit.items.forEach((item, index) => {
    if (!MODULE_RACKS.has(item.slot.type) || !isRunning(item.state)) {
      return;
    }
    const attributes = calculation.items[index]?.attributes;
    const value = (id: number): number | undefined => attributes?.get(id)?.value;
    const signature = ship.get(ATTRIBUTE.signatureRadius)?.sources;

    // 带信号半径加成、但引擎没给舰船加上的：微型跳跃力场发生器、跃迁扰断力场发生器
    // （微型跃迁推进器也带 signatureRadiusBonusPercent，但引擎已经加上了）
    const jumpField = value(ATTRIBUTE.signatureRadiusBonusPercent);
    if (jumpField !== undefined && !fromItem(signature, index)) {
      add(ATTRIBUTE.signatureRadius, {
        operator: 'post_percent',
        value: jumpField,
        penalized: true,
      });
    }
    const bubble = value(ATTRIBUTE.signatureRadiusBonus);
    const isBubble = value(ATTRIBUTE.massBonusPercentage) !== undefined;
    if (bubble !== undefined && isBubble && !item.charge && !fromItem(signature, index)) {
      add(ATTRIBUTE.signatureRadius, { operator: 'post_percent', value: bubble, penalized: false });
    }

    const hull = HULL_RESONANCE.filter(
      ([target, from]) => value(from) !== undefined && !fromItem(ship.get(target)?.sources, index),
    );
    if (hull.length === HULL_RESONANCE.length) {
      for (const [target, from] of hull) {
        add(target, { operator: 'post_mul', value: value(from)!, penalized: true });
      }
    }

    for (const [target, from] of SENSOR_STRENGTH) {
      const bonus = value(from);
      if (bonus !== undefined && bonus !== 0 && !fromItem(ship.get(target)?.sources, index)) {
        add(target, { operator: 'post_percent', value: bonus, penalized: true });
      }
    }
  });

  const unpenalizeMjd = (source: Source) => source.effect_id === MJD_SIGNATURE_EFFECT;
  for (const attribute of new Set([ATTRIBUTE.signatureRadius, ...extra.keys()])) {
    const current = ship.get(attribute);
    if (!current) {
      continue;
    }
    const sources = current.sources ?? [];
    const changesMjd = attribute === ATTRIBUTE.signatureRadius && sources.some(unpenalizeMjd);
    if (!extra.has(attribute) && !changesMjd) {
      continue;
    }
    const modifiers = [
      ...modifiersOf(sources, attribute === ATTRIBUTE.signatureRadius ? unpenalizeMjd : undefined),
      ...(extra.get(attribute) ?? []),
    ];
    result.ship.set(attribute, evaluate(current.base, modifiers));
  }

  // 攻城模块的武器加成单独计算叠加惩罚（不和超载、伤害模块等一起），DPS 和齐射按变化重算
  const unpenalizeSiege = (source: Source) => source.effect_id === SIEGE_EFFECT;
  const recompute = (value: AttributeValue | undefined): number | undefined => {
    if (
      !value?.sources?.some((source) => unpenalizeSiege(source) && source.penalty !== undefined)
    ) {
      return undefined;
    }
    return evaluate(value.base, modifiersOf(value.sources, unpenalizeSiege));
  };
  fit.items.forEach((_, index) => {
    const item = calculation.items[index];
    const attributes = item?.attributes;
    if (!attributes) {
      return;
    }
    const read = (id: number): number => attributes.get(id)?.value ?? 0;
    let damageRatio = 1;
    const multiplier = attributes.get(ATTRIBUTE.damageMultiplier);
    const correctedMultiplier = recompute(multiplier);
    if (correctedMultiplier !== undefined && multiplier!.value !== 0) {
      damageRatio *= correctedMultiplier / multiplier!.value;
    }
    const chargeDamage = CHARGE_DAMAGE.map((id) => item.charge?.attributes.get(id));
    const before = chargeDamage.reduce((sum, value) => sum + (value?.value ?? 0), 0);
    const after = chargeDamage.reduce(
      (sum, value) => sum + (recompute(value) ?? value?.value ?? 0),
      0,
    );
    if (before > 0) {
      damageRatio *= after / before;
    }
    const speed = attributes.get(ATTRIBUTE.speed);
    const correctedSpeed = recompute(speed);
    if (damageRatio === 1 && correctedSpeed === undefined) {
      return;
    }
    const oldSpeed = speed?.value ?? 0;
    const newSpeed = correctedSpeed ?? oldSpeed;
    const dps = read(ATTRIBUTE.dps);
    const reload = read(ATTRIBUTE.reloadTime);
    const shots = shotsPerClip(attributes, item.charge?.attributes) ?? 0;
    result.volley += read(ATTRIBUTE.damageVolley) * (damageRatio - 1);
    if (oldSpeed > 0 && newSpeed > 0) {
      result.dps += dps * (damageRatio * (oldSpeed / newSpeed) - 1);
      // 计入换弹：每个弹夹打 shots 发后换弹 reload 毫秒
      const reloadRatio =
        shots > 0 ? (shots * oldSpeed + reload) / (shots * newSpeed + reload) : oldSpeed / newSpeed;
      result.dpsWithReload += read(ATTRIBUTE.dpsWithReload) * (damageRatio * reloadRatio - 1);
    }
  });

  return result;
}
