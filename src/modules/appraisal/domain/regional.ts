import type { RegionalAverage } from '@/core/capabilities/prices';

export interface RegionalDelta {
  direction: 'up' | 'down';
  /** 与星域均价相差的百分比（正数，一位小数前的原始值） */
  percent: number;
}

/**
 * 单价与星域均价比：高于均价是 up，低于是 down；相等、没有均价或没有成交价（0）时没有箭头。
 * 只用于成交模式的买卖单价列，小计列、快速模式、直连兜底都不显示。
 */
export function regionalDelta(
  unitPrice: number,
  regional: RegionalAverage | null | undefined,
): RegionalDelta | undefined {
  if (!regional || !(regional.average > 0) || !(unitPrice > 0)) {
    return undefined;
  }
  const diff = unitPrice - regional.average;
  if (Math.abs(diff) <= regional.average * 1e-9) {
    return undefined;
  }
  return {
    direction: diff > 0 ? 'up' : 'down',
    percent: (Math.abs(diff) / regional.average) * 100,
  };
}
