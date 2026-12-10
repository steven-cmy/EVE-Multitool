/**
 * 价格（ISK）的统一格式：会计格式。
 *
 * - 固定两位小数，千分位与小数点按界面语言（Intl.NumberFormat）；
 * - 空值 / NaN / Infinity 显示 “—”；
 * - 负数用前置负号（不用括号，复制后仍是合法数字）；
 * - `useGrouping: ALWAYS_GROUP`：西班牙语等语言默认 4 位数不分组，这里强制分组，保证各语言一致。
 */

export const EMPTY_PRICE = '—';

export type PriceValue = number | null | undefined;

export interface PricePart {
  type: Intl.NumberFormatPartTypes;
  value: string;
}

/** TS 的 lib 还没有 'always'（ES2023 Intl.NumberFormat v3），运行时所有现代浏览器都支持 */
const ALWAYS_GROUP = 'always' as unknown as boolean;

const formatters = new Map<string, Intl.NumberFormat>();

const formatterFor = (locale: string): Intl.NumberFormat => {
  let formatter = formatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      useGrouping: ALWAYS_GROUP,
    });
    formatters.set(locale, formatter);
  }
  return formatter;
};

export const isPrice = (value: PriceValue): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** `1234567.891` → `1,234,567.89`（按语言）；空值 → `—` */
export const formatPrice = (value: PriceValue, locale: string): string =>
  isPrice(value) ? formatterFor(locale).format(value) : EMPTY_PRICE;

/** 拆成片段，供组件把分组符号渲染成“不可选中”的装饰，使复制得到不带千分位的数 */
export const priceParts = (value: number, locale: string): PricePart[] =>
  formatterFor(locale).formatToParts(value);

/**
 * 紧凑写法（保持装配页原有行为）：≥10 亿 `1.23B`，≥100 万 `1.23M`，≥1000 `1.2K`，其余取整。
 * 单位字母不随语言变化（与游戏内一致）。
 */
export const formatCompactPrice = (value: PriceValue): string => {
  if (!isPrice(value)) return EMPTY_PRICE;
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toFixed(0);
};

/** 非价格的数量（件数、体积）：按语言分组，最多两位小数 */
export const formatQuantity = (value: PriceValue, locale: string, maximumFractionDigits = 0): string =>
  isPrice(value)
    ? value.toLocaleString(locale, { maximumFractionDigits, useGrouping: ALWAYS_GROUP })
    : EMPTY_PRICE;
