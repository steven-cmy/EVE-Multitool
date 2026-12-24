/**
 * 批量建议：同样的目标一次做几份，每一份的成本怎么变，要多压多少钱，多出来的余料够用多久。
 * 省下来的来自取整损耗变小和每趟运费摊薄，做到后面会越来越少。
 */
import type { PlanSummary } from './profit';
import type { ResolvedPlan } from './resolve';

export const SCALE_FACTORS = [1, 2, 3, 5, 10, 20] as const;

export interface ScaleRow {
  factor: number;
  /** 做一份的成本，包括成品运费，不含余料；缺价格时是 NaN */
  unit: number;
  /** 一共要拿出来的钱，包括余料占的 */
  total: number;
  surplusCost: number;
  /** 余料最多还能用在几份上 */
  lasts: number;
  /** 做完要多久，秒 */
  seconds?: number;
}

/** 每种余料够再做几份 */
export function surplusLasts(plan: ResolvedPlan, factor = 1): Map<number, number> {
  const lasts = new Map<number, number>();
  for (const node of plan.nodes.values()) if (node.surplus > 0) lasts.set(node.typeID, (node.surplus * factor) / node.demand);
  return lasts;
}

export function scaleRow(factor: number, plan: ResolvedPlan, summary: PlanSummary, seconds?: number): ScaleRow {
  return {
    factor,
    unit: (summary.goodsCost + summary.freightOut) / factor,
    total: summary.totalCost + summary.freightOut,
    surplusCost: summary.surplusCost,
    lasts: Math.max(0, ...surplusLasts(plan, factor).values()),
    seconds,
  };
}

/** 能省的里已经省到九成的最小份数；多做也省不到 0.5% 时没有 */
export function enoughFactor(rows: readonly ScaleRow[]): number | undefined {
  const first = rows[0]?.unit ?? Number.NaN;
  const best = Math.min(...rows.map((row) => row.unit));
  if (!(first - best > first * 0.005)) return undefined;
  return rows.find((row) => first - row.unit >= (first - best) * 0.9)?.factor;
}
