import {
  type GetMarketsRegionIdOrdersOrderTypeEnum,
} from 'eve-esi-client-ts';
import { COMPAT_DATE, marketApi } from './client';

/**
 * 这个模块**只负责**调 ESI 取市场订单，不做统计、不碰缓存表。
 * 统计逻辑在 `src/api/market/stats.ts`，页面请用 `src/api/market` 的门面。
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

  return orders;
}
