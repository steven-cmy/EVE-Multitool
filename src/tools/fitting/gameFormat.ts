/**
 * 游戏内装配窗口的数字格式（和 `format.ts` 的 pyfa 风格不同）：
 * 千位逗号、固定小数位，例如 `1,576.6`、`0.3366x`、`9.08s`、`47.50 km`、`00:00:36`。
 */

const fixed = (value: number, digits: number): string =>
  value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

const finite = (value: number): boolean => Number.isFinite(value);

/** 固定小数位：`fixedNumber(1576.64, 1)` → `1,576.6` */
export const fixedNumber = (value: number, digits = 1): string =>
  finite(value) ? fixed(value, digits) : '—';

/** 整数，千位逗号：`27,462` */
export const wholeNumber = (value: number): string => (finite(value) ? fixed(Math.round(value), 0) : '—');

/** 距离：不到 1 km 用米，其余用 km 两位小数 */
export const distanceKm = (meters: number): string =>
  !finite(meters) ? '—' : meters >= 1000 ? `${fixed(meters / 1000, 2)} km` : `${fixed(meters, 0)} m`;

/** 速度：`1518.7 m/s` */
export const speedMs = (value: number): string => (finite(value) ? `${fixed(value, 1)} m/s` : '—');

/** 倍率：`0.3366x`（四位小数） */
export const multiplier = (value: number): string => (finite(value) ? `${fixed(value, 4)}x` : '—');

/** 秒 → `9.08s` */
export const seconds2 = (value: number): string => (finite(value) ? `${fixed(value, 2)}s` : '—');

/** 秒 → `00:00:36`（电容耗尽倒计时） */
export function clock(totalSeconds: number): string {
  if (!finite(totalSeconds) || totalSeconds < 0) {
    return '—';
  }
  const whole = Math.floor(totalSeconds);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(whole / 3600))}:${pad(Math.floor((whole % 3600) / 60))}:${pad(whole % 60)}`;
}

/** 秒 → `8m 10s`（电容充满时间） */
export function minutesSeconds(totalSeconds: number): string {
  if (!finite(totalSeconds) || totalSeconds < 0) {
    return '—';
  }
  const whole = Math.round(totalSeconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return minutes > 0 ? `${minutes}m ${rest}s` : `${rest}s`;
}

/**
 * 电容变化占峰值回充的百分比：游戏里 Δ -26.4 GJ/s 对应 (-417.4%)，
 * 分母是峰值回充速度 = 2.5 × 容量 / 回充时间（秒）。
 */
export function capDeltaPercent(delta: number, capacity: number, rechargeSeconds: number): number {
  if (!finite(delta) || !(capacity > 0) || !(rechargeSeconds > 0)) {
    return 0;
  }
  return (delta / ((2.5 * capacity) / rechargeSeconds)) * 100;
}

/** 带符号的百分比：`-417.4%` */
export const signedPercent = (value: number): string =>
  finite(value) ? `${value > 0 ? '+' : ''}${fixed(value, 1)}%` : '—';

/** 电容状态：引擎用 depletesIn < 0 表示稳定（stable 是稳定时的百分比） */
export interface CapacitorStatus {
  stable: boolean;
  percent: number;
  seconds: number;
}

export function capacitorStatus(cap: { stable: number; depletesIn: number }): CapacitorStatus {
  const stable = cap.depletesIn < 0 || cap.stable > 99.9;
  return { stable, percent: cap.stable, seconds: cap.depletesIn };
}

/** 剩余 / 总量，例如 CPU `-44.0/408.0`：剩余为负时界面标红 */
export function remaining(used: number, total: number, digits = 1): { text: string; over: boolean } {
  const left = total - used;
  return { text: `${fixed(left, digits)}/${fixed(total, digits)}`, over: left < 0 };
}
