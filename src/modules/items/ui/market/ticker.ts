import type { HistoryEntry } from '@/core/capabilities/prices';

/**
 * 滚动价格条的物品：七种基础矿物加莫尔石（工业常用）、PLEX、大型技能注入器、纳米修复膏。
 * 数量保持在十来个，每个物品一次订单请求加一次历史请求，都走门面缓存。
 */
export const TICKER_TYPE_IDS = [34, 35, 36, 37, 38, 39, 40, 11399, 44992, 40520, 28668];

/** 价格条最多显示多少个物品：钉住很多时只取前面的，避免一次发出几百个请求 */
export const TICKER_LIMIT = 30;

/** 一个条目大约多宽（图标、名称、价格、涨跌），用来估算钉住的物品能不能铺满一屏 */
const ITEM_WIDTH_PX = 240;

/** 价格条显示的物品：快捷栏里钉住的；铺不满 `width` 时后面补上默认的几个。同一物品只出现一次 */
export const tickerTypeIds = (pinned: readonly number[], width: number): number[] =>
  [...new Set([...pinned, ...(pinned.length * ITEM_WIDTH_PX < width ? TICKER_TYPE_IDS : [])])].slice(0, TICKER_LIMIT);

/** 当前价相对最近一个完整交易日均价的涨跌百分比；没有历史时为 undefined */
export const changePercent = (price: number, history: HistoryEntry[]): number | undefined => {
  const last = history[history.length - 1];
  if (!last || !(last.average > 0) || !(price > 0)) return undefined;
  return ((price - last.average) / last.average) * 100;
};
