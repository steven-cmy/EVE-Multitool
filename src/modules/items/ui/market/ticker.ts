import type { HistoryEntry } from '@/core/capabilities/prices';

/**
 * 滚动价格条的物品：七种基础矿物加莫尔石（工业常用）、PLEX、大型技能注入器、纳米修复膏。
 * 数量保持在十来个，每个物品一次订单请求加一次历史请求，都走门面缓存。
 */
export const TICKER_TYPE_IDS = [34, 35, 36, 37, 38, 39, 40, 11399, 44992, 40520, 28668];

/** 价格条最多显示多少个物品：快捷栏很大时只取前面的，避免一次发出几百个请求 */
export const TICKER_LIMIT = 30;

/** 价格条显示的物品：常看的几个在前，再接快捷栏里的 */
export const tickerTypeIds = (quickbar: readonly number[]): number[] =>
  [...new Set([...TICKER_TYPE_IDS, ...quickbar])].slice(0, TICKER_LIMIT);

/** 当前价相对最近一个完整交易日均价的涨跌百分比；没有历史时为 undefined */
export const changePercent = (price: number, history: HistoryEntry[]): number | undefined => {
  const last = history[history.length - 1];
  if (!last || !(last.average > 0) || !(price > 0)) return undefined;
  return ((price - last.average) / last.average) * 100;
};
