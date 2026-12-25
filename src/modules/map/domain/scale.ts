/**
 * 击杀数的颜色刻度：按当前数据的分位数分档（分布极不均匀，固定上限会让大部分星系同色）。
 */
export interface ScaleStep {
  /** 这一档的下限（含） */
  min: number;
  color: string;
}

const COLORS = ['#f5f07a', '#ffc21a', '#ff7a1a', '#ff2d2d', '#ff4fd8'];
const QUANTILES = [0.5, 0.75, 0.9, 0.98];

/** 从小到大的分档；没有任何击杀时为空 */
export function killScale(values: Iterable<number>, floor = 1): ScaleStep[] {
  const sorted = [...values].filter((v) => v > 0).sort((a, b) => a - b);
  if (!sorted.length) return [];
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  const mins = [...new Set([floor, ...QUANTILES.map(at)])].sort((a, b) => a - b);
  return mins.map((min, i) => ({ min, color: COLORS[i]! }));
}

/** 在第几档，0 表示不到最低一档 */
export const scaleStep = (steps: ScaleStep[], value: number): number =>
  steps.filter((step) => value >= step.min).length;

export const scaleColor = (steps: ScaleStep[], count: number, none: string): string => {
  let color = none;
  for (const step of steps) if (count >= step.min) color = step.color;
  return color;
};

/** 图例文字：`1–3`、`4`、`≥40` */
export const scaleLegend = (steps: ScaleStep[]): [string, string][] =>
  steps.map((step, i) => {
    const next = steps[i + 1]?.min;
    if (next === undefined) return [step.color, `≥${step.min}`];
    return [step.color, next - 1 > step.min ? `${step.min}–${next - 1}` : String(step.min)];
  });

/** 连续值（成本指数等）的分档：按正值的分位数，图例只写下限 */
export const valueLegend = (
  steps: ScaleStep[],
  format: (value: number) => string,
): [string, string][] => steps.map((step) => [step.color, `≥${format(step.min)}`]);
