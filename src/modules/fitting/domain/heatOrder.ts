import type { Fit, FitItem } from '@eveshipfit/dogma-engine';

/**
 * 按超载热量安排同一排槽位里的装备顺序（纯函数）。
 *
 * 规则来源：https://wiki.eveuniversity.org/Overheating ，数值全部取自引擎算出的 SDE 属性：
 * - 超载的装备每个循环结束时，同排每件装备各有一定概率受损。每次受损多少页面没写，
 *   这里假定等于超载装备的 heatDamage 属性（没有找到能确认的资料）；
 *   概率 = 本排热量 ×（在线的高中低槽装备数 ÷ 高中低槽和改装件槽总数）× 衰减系数 ^ 间隔槽数。
 * - 本排热量 = 1 − e^(−时间 × 舰船产热系数 × 各超载装备产热率之和)。
 * - 只影响同一排，不绕到另一端。空槽、离线和被动装备不产生热量伤害，隔在中间就能降低概率。
 *
 * 顺序只改变“间隔槽数”，不改变产热，所以比较顺序时只看 Σ 每秒热量伤害 × 衰减^间隔。
 */

export type HeatRack = 'high' | 'medium' | 'low';
export const HEAT_RACKS: HeatRack[] = ['high', 'medium', 'low'];

export type HeatPriority = 'high' | 'normal' | 'low';
export const HEAT_PRIORITIES: HeatPriority[] = ['high', 'normal', 'low'];

/** 舰船的热量属性 */
export interface ShipHeat {
  /** heatGenerationMultiplier */
  generation: number;
  /** 每排的 heatAttenuationHi / Med / Low */
  attenuation: Record<HeatRack, number>;
}

/** 一件装备的热量属性（超载状态下） */
export interface ModuleHeat {
  /** heatDamage：每个循环造成的热量伤害；不能超载的装备是 0 */
  damage: number;
  /** heatAbsorbtionRateModifier：每秒产热率 */
  absorption: number;
  /** 循环时间（秒） */
  cycle: number;
  /** 装备自身的结构值 */
  hp: number;
}

/** 一个槽位里的东西；空槽是 undefined */
export interface HeatSlot {
  /** 会不会超载 */
  overheat: boolean;
  priority: HeatPriority;
  /** 同一级里的分量，越大越优先照顾；不写就是 1，彼此同等 */
  weight?: number;
  heat: ModuleHeat;
}

export const canOverheat = (heat: ModuleHeat | undefined): boolean =>
  heat !== undefined && heat.damage > 0 && heat.absorption > 0 && heat.cycle > 0;

const damageRate = (slot: HeatSlot | undefined): number =>
  slot?.overheat && canOverheat(slot.heat) ? slot.heat.damage / slot.heat.cycle : 0;

/** 每个槽位的受损速度（占自身结构值的比例，还没乘本排热量和在线比例） */
export function heatLoads(slots: readonly (HeatSlot | undefined)[], attenuation: number): number[] {
  const rates = slots.map(damageRate);
  return slots.map((slot, at) =>
    slot
      ? rates.reduce(
          (sum, rate, from) => (rate > 0 ? sum + rate * attenuation ** Math.abs(at - from) : sum),
          0,
        ) / slot.heat.hp
      : 0,
  );
}

/**
 * 预计烧毁时间（秒）：从没有热量开始，标为超载的装备一直同时超载，按平均伤害算。
 * 不会受损的是 Infinity。`online` 是在线装备数 ÷ 槽位总数。
 */
export function burnoutTimes(
  slots: readonly (HeatSlot | undefined)[],
  attenuation: number,
  generation: number,
  online: number,
): number[] {
  const rise =
    generation *
    slots.reduce((sum, slot) => sum + (damageRate(slot) > 0 ? slot!.heat.absorption : 0), 0);
  return heatLoads(slots, attenuation).map((load) => {
    if (!(load * online > 0) || !(rise > 0)) {
      return Infinity;
    }
    // 热量对时间积分：t − (1 − e^(−rise·t)) / rise = 1 / (load × online)
    const need = 1 / (load * online);
    let low = need;
    let high = need + 1 / rise;
    for (let step = 0; step < 60; step++) {
      const middle = (low + high) / 2;
      if (middle + Math.expm1(-rise * middle) / rise < need) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return high;
  });
}

/** 小于 0 表示 a 更好；浮点误差以内算相等 */
function compareCosts(a: readonly number[], b: readonly number[]): number {
  for (let index = 0; index < a.length; index++) {
    const difference = a[index]! - b[index]!;
    if (Math.abs(difference) > 1e-7 * Math.max(a[index]!, b[index]!)) {
      return difference;
    }
  }
  return 0;
}

/**
 * 找出最好的顺序，返回 `order[新位置] = 原位置`。
 *
 * 先让高优先级的装备受损最慢，一样时再比中、低优先级。同一级里比受损速度的平方和，
 * 所以会先照顾最快烧毁的那件；每件再乘上自己的 `weight`。结果一样时选移动最少的顺序，本来就最好时不动。
 */
export function bestOrder(
  slots: readonly (HeatSlot | undefined)[],
  attenuation: number,
): number[] {
  const count = slots.length;
  const unchanged = slots.map((_, index) => index);
  if (!slots.some((slot) => damageRate(slot) > 0)) {
    return unchanged;
  }

  // 对结果没有区别的装备归成一类，只枚举不同的排法（最多 8! 种）
  const keys = slots.map((slot) =>
    slot ? `${slot.priority}:${slot.weight ?? 1}:${damageRate(slot)}:${slot.heat.hp}` : 'empty',
  );
  const classes = [...new Set(keys)];
  const classAt = keys.map((key) => classes.indexOf(key));
  const sample = classes.map((_, index) => slots[classAt.indexOf(index)]);
  const left = classes.map((_, index) => classAt.filter((value) => value === index).length);

  const costOf = (arrangement: readonly number[]): number[] => {
    const arranged = arrangement.map((index) => sample[index]);
    const loads = heatLoads(arranged, attenuation);
    return HEAT_PRIORITIES.map((priority) =>
      arranged.reduce(
        (sum, slot, at) => (slot?.priority === priority ? sum + (slot.weight ?? 1) * loads[at]! ** 2 : sum),
        0,
      ),
    );
  };

  let best = classAt;
  let bestCost = costOf(classAt);
  let bestMoves = 0;
  const current: number[] = [];
  const visit = (moves: number) => {
    if (current.length === count) {
      const cost = costOf(current);
      const compared = compareCosts(cost, bestCost);
      if (compared < 0 || (compared === 0 && moves < bestMoves)) {
        best = [...current];
        bestCost = cost;
        bestMoves = moves;
      }
      return;
    }
    const at = current.length;
    for (let index = 0; index < classes.length; index++) {
      if (left[index]! > 0) {
        left[index]!--;
        current.push(index);
        visit(moves + (index === classAt[at] ? 0 : 1));
        current.pop();
        left[index]!++;
      }
    }
  };
  visit(0);

  // 同类里原地不动的先留下，其余按原来的先后补进去
  const order = best.map((index, at) => (index === classAt[at] ? at : -1));
  const rest = classes.map((_, index) =>
    unchanged.filter((at) => classAt[at] === index && order[at] !== at),
  );
  return order.map((from, at) => (from >= 0 ? from : rest[best[at]!]!.shift()!));
}

/** 按 `order[新位置] = 原位置` 移动一排装备；装备、弹药、状态和突变都原样保留 */
export function reorderRack(fit: Fit, kind: HeatRack, order: readonly number[]): Fit {
  const target = new Map(order.map((from, to) => [from, to]));
  return {
    ...fit,
    items: fit.items.map((item) => {
      if (item.slot.type !== kind) {
        return item;
      }
      const to = target.get(item.slot.index);
      return to === undefined || to === item.slot.index
        ? item
        : { ...item, slot: { type: kind, index: to } as FitItem['slot'] };
    }),
  };
}
