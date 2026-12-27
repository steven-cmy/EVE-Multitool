/**
 * 2D 星图放大后写在圆里的数字，和选中的星系旁边的完整说明。
 * 数字按当前着色的含义写；主权、星域这类不是数值的不写，只看颜色。
 */
import { formatCompactPrice, formatQuantity } from '@/shared/price/format';
import { displaySecurity } from '@/shared/route/security';
import type { InsurgencyLevel } from './insurgency';
import type { MapSystem } from '@/shared/route/types';
import { NO_VALUE_COLOR, type Coloring, type ColoringData } from './coloring';

/** 圆里放得下的写法：最多三四个字 */
export function shortNumber(value: number): string {
  for (const [size, unit] of [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ] as const) {
    // 四舍五入后进到这一级的也算，免得写出 1000K
    if (value < size * 0.9995) continue;
    const scaled = value / size;
    return `${scaled < 9.95 ? scaled.toFixed(1).replace(/\.0$/, '') : Math.round(scaled)}${unit}`;
  }
  if (value > 0 && value < 0.5) return '<1';
  return String(Math.round(value));
}

interface NumberText {
  short: (value: number) => string;
  full: (value: number, locale: string) => string;
}
const COUNT: NumberText = {
  short: shortNumber,
  full: (value, locale) => formatQuantity(value, locale, 1),
};
const ISK: NumberText = { short: shortNumber, full: (value) => `${formatCompactPrice(value)} ISK` };
/** 占领方领先为正 */
const signed = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value)}`;
const NUMBERS: Record<string, NumberText> = {
  warzone: {
    short: shortNumber,
    full: (value) => `${value.toFixed(value < 1 ? 1 : 0)}%`,
  },
  advantage: { short: signed, full: signed },
  industry: {
    short: (value) => (value * 100).toFixed(1),
    full: (value) => `${(value * 100).toFixed(2)}%`,
  },
  killValue: ISK,
  killTrend: { short: (value) => value.toFixed(1), full: (value) => `×${value.toFixed(1)}` },
};
const STANDING: NumberText = {
  short: (value) => value.toFixed(1),
  full: (value) => value.toFixed(2),
};
const numberText = (coloring: Coloring, { variant }: ColoringData) =>
  coloring.id === 'mine' && variant === 'standings'
    ? STANDING
    : coloring.id === 'mine' && variant === 'assetValue'
      ? ISK
      : (NUMBERS[coloring.id] ?? COUNT);

/** 有值但只分类、不写数字的 */
const onlyColor = ({ id }: Coloring, { variant }: ColoringData) =>
  id === 'avoid' || (id === 'mine' && variant === 'scanRange');
const amountOf = (coloring: Coloring, data: ColoringData) =>
  onlyColor(coloring, data) ? undefined : coloring.id === 'kills' ? data.counts : data.values;

const insurgencyLevel = (system: MapSystem, { id }: Coloring, { insurgency }: ColoringData) =>
  id === 'corruption' || id === 'suppression' ? insurgency?.get(system.id)?.[id] : undefined;

const levelOf = (system: MapSystem, coloring: Coloring, data: ColoringData) => {
  const { sources, variant } = data;
  const own = insurgencyLevel(system, coloring, data);
  if (own) return own.stage;
  if (coloring.id !== 'sovDevelopment') return undefined;
  const development = sources.sovereignty?.get(system.id)?.development;
  return development?.[variant as keyof typeof development];
};

/** 圆里的数字；没有数值或不是数值的为空 */
export function discText(system: MapSystem, coloring: Coloring, data: ColoringData): string {
  if (coloring.id === 'security') return displaySecurity(system.security).toFixed(1);
  const level = levelOf(system, coloring, data);
  if (level !== undefined) return String(level);
  const value = amountOf(coloring, data)?.get(system.id);
  return value ? numberText(coloring, data).short(value) : '';
}

/** 腐败、镇压的等级和百分比，给 i18n 键 `map.insurgency.stage` 用 */
export const stageParams = ({ stage, percent }: InsurgencyLevel, locale: string) => ({
  stage,
  percent: percent.toLocaleString(locale, { maximumFractionDigits: 1 }),
});

/** 文字，或 i18n 键和参数 */
export type Detail = string | { key: string; params?: Record<string, unknown> };

/** 选中的星系旁边的说明里，当前着色的完整内容；没有数据时为空 */
export function discDetail(
  system: MapSystem,
  coloring: Coloring,
  data: ColoringData,
  locale: string,
): Detail | undefined {
  const own = insurgencyLevel(system, coloring, data);
  if (own) return { key: 'map.insurgency.stage', params: stageParams(own, locale) };
  if (coloring.id === 'security') return displaySecurity(system.security).toFixed(1);
  const level = levelOf(system, coloring, data);
  if (level !== undefined) return String(level);
  const amounts = amountOf(coloring, data);
  if (amounts) {
    const value = amounts.get(system.id);
    const known = coloring.id !== 'advantage' && !data.partial && data.variant !== 'standings';
    if (value === undefined && !known) return undefined;
    if (coloring.id === 'advantage' && value) {
      const side = value > 0 ? 'occupier' : 'attacker';
      return { key: `map.advantage.by.${side}`, params: { value: Math.abs(Math.round(value)) } };
    }
    return numberText(coloring, data).full(value ?? 0, locale);
  }
  // 图例按势力分行，类型要另写
  const front = coloring.id === 'fronts' && data.fronts?.get(system.id);
  if (front) return { key: `map.front.${front}` };
  // 分类的：和它同色的那一条图例
  const { legend } = coloring;
  const color = coloring.color(system, data);
  if (color === NO_VALUE_COLOR) return undefined;
  const rows = typeof legend === 'function' ? legend(data) : legend;
  const text = rows?.find(([shown]) => shown === color)?.[1];
  return text?.startsWith('map.') ? { key: text } : text;
}
