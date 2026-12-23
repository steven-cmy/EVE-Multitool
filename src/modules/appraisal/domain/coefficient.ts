/**
 * 估价系数（百分比）：取到的价格统一乘以它，方便按固定折扣报收购价等。100 表示不调整。
 * 只在显示、复制时相乘；行里存的始终是市场原价，涨跌箭头也按原价比较。
 */
export const DEFAULT_COEFFICIENT = 100;
export const MIN_COEFFICIENT = 0.01;
export const MAX_COEFFICIENT = 1000;

const KEY = 'appraisal-coefficient';

/** 不是数字或超出范围时按 100 处理；最多两位小数 */
export function normalizeCoefficient(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_COEFFICIENT;
  const rounded = Math.round(value * 100) / 100;
  return rounded >= MIN_COEFFICIENT && rounded <= MAX_COEFFICIENT ? rounded : DEFAULT_COEFFICIENT;
}

export const applyCoefficient = (value: number, coefficient: number): number =>
  coefficient === DEFAULT_COEFFICIENT ? value : (value * coefficient) / 100;

export function readCoefficient(): number {
  try {
    return normalizeCoefficient(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULT_COEFFICIENT;
  }
}

export function writeCoefficient(coefficient: number): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(coefficient));
  } catch {
    // 忽略存储失败
  }
}
