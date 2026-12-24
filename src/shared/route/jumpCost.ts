/**
 * 跳跃的燃料、冷却和疲劳（纯函数），星图和生产计划的物流共用。
 * 燃料 = 光年 × 每光年用量 × 技能减免；官方没写怎么取整，这里每跳向上取整。
 * 冷却和疲劳按 EVE University：Jump drives；疲劳距离的倍率是 SDE 属性 jumpFatigueMultiplier（1971）。
 */
const MAX_COOLDOWN = 30;
const MAX_FATIGUE = 300;

export const hopFuel = (lightYears: number, fuelPerLy: number): number =>
  Math.ceil(lightYears * fuelPerLy - 1e-9);

/** 每光年用量算上技能；战略货舰另有一个技能再减 */
export const skilledFuelPerLy = (base: number, conservation: number, jumpFreighters = 0): number =>
  base * (1 - 0.1 * conservation) * (1 - 0.1 * jumpFreighters);

export interface JumpTimer {
  /** 跳完要等多少分钟才能再跳 */
  cooldown: number;
  /** 刚跳完时的疲劳（分钟） */
  fatigue: number;
  /** 下一跳之前还要干等多少分钟：冷却减去路上过门用掉的 */
  wait: number;
}

/**
 * 从没有疲劳开始，冷却一结束就跳；冷却和疲劳都按现实时间 1:1 消退，过门的时候也在走。
 * between 是每一跳之后、下一跳之前过门用掉的分钟数。
 */
export function jumpTimers(
  lightYears: readonly number[],
  multiplier = 1,
  between: readonly number[] = [],
): JumpTimer[] {
  let left = 0;
  return lightYears.map((ly, index) => {
    const effective = ly * multiplier;
    const cooldown = Math.min(MAX_COOLDOWN, Math.max(left / 10, 1 + effective));
    const fatigue = Math.min(MAX_FATIGUE, Math.max(left, 10) * (1 + effective));
    const busy = between[index] ?? 0;
    left = Math.max(0, fatigue - Math.max(cooldown, busy));
    return { cooldown, fatigue, wait: Math.max(0, cooldown - busy) };
  });
}

/** 全程要干等的分钟数；最后一跳之后不用等 */
export const totalWait = (timers: readonly JumpTimer[]): number =>
  timers.slice(0, -1).reduce((sum, timer) => sum + timer.wait, 0);
