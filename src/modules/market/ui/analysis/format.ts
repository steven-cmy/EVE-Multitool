import { computed } from 'vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { formatPrice } from '@/shared/price/format';

/** 分析面板里统一的数字格式 */
export function useMarketFormat() {
  const langStore = useLanguageStore();
  const lang = computed(() => langStore.getNameLang());
  const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

  const format = (value: number | undefined, options: Intl.NumberFormatOptions): string =>
    value === undefined || !Number.isFinite(value)
      ? '—'
      : value.toLocaleString(uiLang.value, options);

  return {
    /** 官方名称用的语言；数字、日期用 uiLang */
    lang,
    uiLang,
    /** 纯文本价格（图表标签、悬浮提示）：会计格式的数值部分；表格单元格请用 PriceText */
    isk: (value?: number) => formatPrice(value, langStore.getLocale()),
    int: (value?: number) => format(value, { maximumFractionDigits: 0 }),
    compact: (value?: number) =>
      format(value, { notation: 'compact', maximumFractionDigits: 2 }),
    percent: (value?: number) =>
      value === undefined || !Number.isFinite(value)
        ? '—'
        : `${format(value, { maximumFractionDigits: 2 })}%`,
  };
}

export const cssVar = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** 各指标的线条颜色；图例与图表共用 */
export const LINE_COLORS = {
  price: '#55b7d4',
  ma0: '#d7a34a',
  ma1: '#b48ce0',
  ma2: '#e87fb0',
  bollingerUpper: '#6f9fd8',
  bollingerMiddle: '#4f6f98',
  bollingerLower: '#6f9fd8',
  channelUpper: '#8fa86a',
  channelLower: '#8fa86a',
  volumeMa: '#d7a34a',
  volatility: '#e6c16a',
  dailyRange: '#7fd0c0',
} as const;

export const HUB_COLORS: Record<string, string> = {
  jita: '#55b7d4',
  amarr: '#d7a34a',
  dodixie: '#69b38a',
  rens: '#e86b63',
  hek: '#b48ce0',
};

/** 图表标签字号（px）：随根字号缩放，标准档为 12px */
export const chartFontSize = (): number =>
  Math.round((parseFloat(getComputedStyle(document.documentElement).fontSize) || 14) * (12 / 14));
