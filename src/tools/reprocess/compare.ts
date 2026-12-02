/** 直接卖与精炼后卖的比较结果 */
export type ReprocessAdvice = 'refine' | 'sell' | 'tie' | 'unknown';

/**
 * 比较“直接卖”和“精炼后卖”哪个更划算。
 * 缺价时（原矿或任一产出材料没有价格）结果不可信，返回 'unknown'；
 * 数值相等返回 'tie'；负价照常比较大小。
 */
export const compareOptions = (
  direct: number,
  refined: number,
  hasMissingPrice: boolean,
): ReprocessAdvice => {
  if (hasMissingPrice || !Number.isFinite(direct) || !Number.isFinite(refined)) return 'unknown';
  if (refined > direct) return 'refine';
  if (refined < direct) return 'sell';
  return 'tie';
};
