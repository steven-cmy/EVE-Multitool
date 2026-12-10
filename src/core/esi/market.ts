import {
  type GetMarketsRegionIdOrdersOrderTypeEnum,
} from 'eve-esi-client-ts';
import { COMPAT_DATE, marketApi } from './client';
import type { HistoryEntry, ReferencePrice } from '../capabilities/prices/source';

/**
 * 这个模块**只负责**调 ESI 取市场数据（订单 + 历史），不做统计、不碰缓存表。
 * 统计逻辑在 `src/core/capabilities/prices/stats.ts`，页面请用 `src/core/capabilities/prices` 的门面。
 */

export interface EsiMarketOrder {
  order_id: number;
  type_id: number;
  location_id: number;
  price: number;
  volume_remain: number;
  is_buy_order: boolean;
  duration: number;
  issued: string;
  min_volume: number;
  range: string;
  system_id: number;
  volume_total: number;
}

/** 单个物品在交易密集星域最多几页；超过说明请求参数有问题，不要继续翻 */
const MAX_PAGES = 20;

const ORDER_TYPE_ALL = 'all' as GetMarketsRegionIdOrdersOrderTypeEnum;

async function requestPage(
  regionId: number,
  typeId: number,
  page: number,
): Promise<{ orders: EsiMarketOrder[]; pages: number }> {
  const response = await marketApi.getMarketsRegionIdOrders(
    ORDER_TYPE_ALL,
    regionId,
    COMPAT_DATE,
    page,
    typeId,
  );

  const headers = response.headers as Record<string, string | undefined>;
  const pages = Number(headers['x-pages'] ?? headers['X-Pages'] ?? 1) || 1;

  return {
    orders: response.data as unknown as EsiMarketOrder[],
    pages,
  };
}

/**
 * 取某个物品在星域内的全部订单。
 * 带 `type_id` 时通常只有 1 页；`x-pages > MAX_PAGES` 直接抛错，避免误发几百个请求。
 */
export async function fetchRegionOrders(
  regionId: number,
  typeId: number,
): Promise<EsiMarketOrder[]> {
  const first = await requestPage(regionId, typeId, 1);

  if (first.pages > MAX_PAGES) {
    throw new Error(
      `ESI returned ${first.pages} pages for type ${typeId} in region ${regionId}; refusing to fetch all`,
    );
  }

  const orders = [...first.orders];

  for (let page = 2; page <= first.pages; page++) {
    const next = await requestPage(regionId, typeId, page);
    orders.push(...next.orders);
  }

  // 翻页期间 ESI 刷新缓存时订单可能在页间移动，按 order_id 去重
  return first.pages > 1
    ? [...new Map(orders.map((order) => [order.order_id, order])).values()]
    : orders;
}

/**
 * 某个市场分组下的物品 id（SDE 没有这个反向关系，只能问 ESI）。
 * 返回里可能包含未发布的物品，调用方需要自己过滤。
 */
export async function getMarketGroupTypeIds(marketGroupId: number): Promise<number[]> {
  const response = await marketApi.getMarketsGroupsMarketGroupId(marketGroupId, COMPAT_DATE);
  const data = response.data as unknown as { types?: number[] };
  return data.types ?? [];
}

export interface EsiReferencePriceRow {
  type_id: number;
  adjusted_price?: number;
  average_price?: number;
}

/**
 * CCP 参考价（`/markets/prices`，全宇宙）。
 * `average_price` 是近期成交均价，`adjusted_price` 只用于工业任务费，不要当市场价。
 */
export async function fetchReferencePrices(): Promise<{
  prices: Map<number, ReferencePrice>;
  expires: number;
}> {
  const response = await marketApi.getMarketsPrices(COMPAT_DATE);
  const rows = response.data as unknown as EsiReferencePriceRow[];
  const prices = new Map<number, ReferencePrice>();

  for (const row of rows) {
    prices.set(row.type_id, {
      typeId: row.type_id,
      averagePrice: row.average_price ?? 0,
      adjustedPrice: row.adjusted_price ?? 0,
    });
  }

  const headers = response.headers as Record<string, string | undefined>;
  const expiresAt = new Date(headers['expires'] ?? headers['Expires'] ?? '').getTime();
  const expires = Number.isFinite(expiresAt) ? expiresAt : Date.now() + 20 * 60_000;

  return { prices, expires };
}

export interface EsiHistoryEntry {
  average: number;
  date: string;
  highest: number;
  lowest: number;
  order_count: number;
  volume: number;
}

/**
 * 日线历史（最近约 13 个月），按日期升序返回。
 * 注意：ESI 只有星域级历史，没有按空间站的历史。
 */
export async function fetchMarketHistory(
  regionId: number,
  typeId: number,
): Promise<HistoryEntry[]> {
  const response = await marketApi.getMarketsRegionIdHistory(regionId, typeId, COMPAT_DATE);
  const rows = response.data as unknown as EsiHistoryEntry[];

  return rows
    .map((row) => ({
      date: row.date,
      average: row.average,
      highest: row.highest,
      lowest: row.lowest,
      volume: row.volume,
      orderCount: row.order_count,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
