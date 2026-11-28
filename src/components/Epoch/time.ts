/**
 * 时间计算器的纯函数。
 *
 * 语义（T17 起）：
 * - 年 / 月：按 UTC 日历加减（`setUTCFullYear` / `setUTCMonth`）。
 *   1 月 31 日 + 1 个月按 JS 的溢出规则落到 3 月 3 日。
 * - 周 / 日 / 时 / 分 / 秒：固定时长（60/3600/86400/604800 秒）。
 * - 统一用 UTC 计算，避免宿主时区 / DST 影响绝对时间戳。
 */

export type DeltaUnit = 'year' | 'month' | 'week' | 'day' | 'hour' | 'minute' | 'second';

export type TimeDelta = Partial<Record<DeltaUnit, number>>;

/** 固定时长单位（秒） */
export const FIXED_UNIT_SECONDS = {
  week: 604800,
  day: 86400,
  hour: 3600,
  minute: 60,
  second: 1,
} as const;

/** `Date` 能表示的最大毫秒数（±8.64e15） */
const MAX_DATE_MS = 8.64e15;

/** 秒级时间戳是否在 `Date` 可表示范围内 */
export function isValidSeconds(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value * 1000) <= MAX_DATE_MS;
}

/**
 * 把路由参数 / props 里的字符串解析成秒级时间戳。
 * 空字符串、非数字、非有限值、超出 Date 范围都返回 undefined。
 */
export function parseSeconds(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return isValidSeconds(raw) ? raw : undefined;
  }
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return undefined;
  }
  const parsed = Number(trimmed);
  return isValidSeconds(parsed) ? parsed : undefined;
}

/**
 * 在秒级时间戳上加减一个时间量，返回新的秒级时间戳。
 * 超出 `Date` 范围时返回 NaN（调用方负责忽略）。
 */
export function applyDelta(baseSeconds: number, delta: TimeDelta): number {
  const baseMs = baseSeconds * 1000;
  if (!Number.isFinite(baseMs) || Math.abs(baseMs) > MAX_DATE_MS) {
    return Number.NaN;
  }

  const date = new Date(baseMs);
  const years = delta.year ?? 0;
  const months = delta.month ?? 0;

  if (years !== 0) {
    date.setUTCFullYear(date.getUTCFullYear() + years);
  }
  if (months !== 0) {
    date.setUTCMonth(date.getUTCMonth() + months);
  }

  let seconds = Math.floor(date.getTime() / 1000);
  if (!Number.isFinite(seconds)) {
    return Number.NaN;
  }

  for (const unit of Object.keys(FIXED_UNIT_SECONDS) as (keyof typeof FIXED_UNIT_SECONDS)[]) {
    const amount = delta[unit] ?? 0;
    if (amount !== 0) {
      seconds += amount * FIXED_UNIT_SECONDS[unit];
    }
  }

  return isValidSeconds(seconds) ? seconds : Number.NaN;
}

/** 某个时刻的时区偏移（UTC − 本地，毫秒）；随夏令时变化 */
export function offsetAt(ms: number): number {
  return new Date(ms).getTimezoneOffset() * 60000;
}

/**
 * DatePicker 的 `value` 是「本地时区里的墙上时间」的毫秒数。
 * UTC 显示模式下加偏移，让选择器显示 UTC 数字。
 */
export function utcToPickerValue(utcMs: number): number {
  return utcMs + offsetAt(utcMs);
}

/** `utcToPickerValue` 的逆运算 */
export function pickerValueToUtc(pickerMs: number): number {
  return pickerMs - offsetAt(pickerMs);
}
