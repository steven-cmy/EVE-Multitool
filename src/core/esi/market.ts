import { esiGet } from './get';
import type { EsiGet } from './types';
import type { HistoryEntry, ReferencePrice } from '../capabilities/prices/source';

/**
 * 这个模块**只负责**调 ESI 取市场数据（订单 + 历史），不做统计、不碰缓存表。
 * 统计逻辑在 `src/core/capabilities/prices/stats.ts`，页面请用 `src/core/capabilities/prices` 的门面。
 */

export type EsiMarketOrder = EsiGet<'/markets/{region_id}/orders'>[number];

/** 单个物品在交易密集星域最多几页；超过说明请求参数有问题，不要继续翻 */
const MAX_PAGES = 20;

const requestPage = (regionId: number, typeId: number, page: number) =>
  esiGet('/markets/{region_id}/orders', {
    path: { region_id: regionId },
    query: { order_type: 'all', page, type_id: typeId },
  });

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

  const orders = [...first.data];

  for (let page = 2; page <= first.pages; page++) {
    const next = await requestPage(regionId, typeId, page);
    orders.push(...next.data);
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
  const { data } = await esiGet('/markets/groups/{market_group_id}', {
    path: { market_group_id: marketGroupId },
  });
  return data.types ?? [];
}

/**
 * CCP 参考价（`/markets/prices`，全宇宙）。
 * `average_price` 是近期成交均价，`adjusted_price` 只用于工业任务费，不要当市场价。
 */
export async function fetchReferencePrices(): Promise<{
  prices: Map<number, ReferencePrice>;
  expires: number;
}> {
  const { data: rows, expires = Date.now() + 20 * 60_000 } = await esiGet('/markets/prices', {});
  const prices = new Map<number, ReferencePrice>();

  for (const row of rows) {
    prices.set(row.type_id, {
      typeId: row.type_id,
      averagePrice: row.average_price ?? 0,
      adjustedPrice: row.adjusted_price ?? 0,
    });
  }

  return { prices, expires };
}

/**
 * 日线历史（最近约 13 个月），按日期升序返回。
 * 注意：ESI 只有星域级历史，没有按空间站的历史。
 */
export async function fetchMarketHistory(
  regionId: number,
  typeId: number,
): Promise<HistoryEntry[]> {
  const { data: rows } = await esiGet('/markets/{region_id}/history', {
    path: { region_id: regionId },
    query: { type_id: typeId },
  });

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
