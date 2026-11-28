/**
 * 属性面板的数字格式（对齐 pyfa / 游戏属性面板）：
 * - `9.14k`、`21.3k`、`222k`：3 位有效数字 + k；
 * - `56.2 km`、`132 km`：距离；
 * - `48%`：抗性/百分比取整；
 * - `0.3366x`：倍率 4 位有效数字。
 */

export type StatFormat =
  | 'hp'
  | 'number'
  | 'integer'
  | 'distance'
  | 'percent'
  | 'rate'
  | 'speed'
  | 'time'
  | 'multiplier';

const sig = (value: number, digits: number): string => {
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  if (abs === 0) {
    return '0';
  }
  const magnitude = Math.floor(Math.log10(abs)) + 1;
  const factor = 10 ** (digits - magnitude);
  // 加一个极小的 epsilon，避免 56.15 在二进制里是 56.149999… 被舍成 56.1
  const rounded = Math.round(abs * factor + 1e-6) / factor;
  return (sign * rounded).toLocaleString('en-US', {
    maximumFractionDigits: Math.max(0, digits - magnitude),
  });
};

const grouped = (value: number, digits = 0): string =>
  value.toLocaleString('en-US', { maximumFractionDigits: digits });

export function formatStat(value: number, format: StatFormat): string {
  if (!Number.isFinite(value)) {
    return '—';
  }

  switch (format) {
    case 'hp':
      return value >= 1000 ? `${sig(value / 1000, 3)}k` : grouped(value);
    case 'distance':
      return value >= 1000 ? `${sig(value / 1000, 3)} km` : `${grouped(value)} m`;
    case 'percent':
      return `${grouped(value * 100)}%`;
    case 'rate':
      return value >= 1000 ? `${sig(value / 1000, 3)}k EHP/s` : `${sig(value, 3)} EHP/s`;
    case 'speed':
      return `${grouped(value)} m/s`;
    case 'time':
      return `${grouped(value)} s`;
    case 'multiplier':
      return `${sig(value, 4)}x`;
    case 'integer':
      return grouped(value);
    case 'number':
    default:
      return value >= 10000 ? `${sig(value / 1000, 3)}k` : sig(value, 3);
  }
}

/** 抗性 = 1 - 共振值，用于防御面板的百分比 */
export const resistance = (resonance: number | undefined): number =>
  Math.min(1, Math.max(0, 1 - (resonance ?? 1)));
