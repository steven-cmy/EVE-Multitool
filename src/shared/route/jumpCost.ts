/**
 * 跳跃的燃料、冷却和疲劳（纯函数），星图和生产计划的物流共用。
 * 燃料 = 光年 × 每光年用量 × 技能减免；官方没写怎么取整，这里每跳向上取整。
 * 冷却和疲劳按 EVE University：Jump drives；疲劳距离的倍率是 SDE 属性 jumpFatigueMultiplier（1971）。
 */
/** 上限，分钟 */
export const MAX_COOLDOWN = 30;
export const MAX_FATIGUE = 300;
/** 疲劳低于这么多分钟时，按这么多算 */
export const MIN_FATIGUE = 10;

export const hopFuel = (lightYears: number, fuelPerLy: number): number =>
  Math.ceil(lightYears * fuelPerLy - 1e-9);

/** 每光年用量算上技能；战略货舰另有一个技能再减 */
export const skilledFuelPerLy = (base: number, conservation: number, jumpFreighters = 0): number =>
  base * (1 - 0.1 * conservation) * (1 - 0.1 * jumpFreighters);

/** 跳完以后的计时，分钟。都按现实时间 1:1 消退 */
export interface JumpTimer {
  /** 要等多久才能再跳 */
  cooldown: number;
  fatigue: number;
}

/** 起跳时还有 fatigue 分钟疲劳，跳 effective 光年（已乘舰船的疲劳倍率） */
export const afterJump = (fatigue: number, effective: number): JumpTimer => ({
  cooldown: Math.min(MAX_COOLDOWN, Math.max(fatigue / 10, 1 + effective)),
  fatigue: Math.min(MAX_FATIGUE, Math.max(fatigue, MIN_FATIGUE) * (1 + effective)),
});
