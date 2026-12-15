/**
 * 成交模式的逐物品回退路径：后端不可用（离线、星域未镜像、玩家建筑）或请求失败时，
 * 逐个物品取星域订单，在浏览器里过滤、排序、吃单。限速、缓存和合并都在市场门面与
 * `core/esi/rateLimit.ts` 之后，这里不另加人为限制。
 */
import {
  getMarketOrders,
  type MarketLocation,
  type MarketWalkItem,
  type MarketWalkResult,
} from '@/core/capabilities/prices';
import { marketLocationFor } from '@/core/capabilities/prices/globalMarket';
import { buildBook, stationScope } from '@/modules/market';
import { walkOrders } from './pricing';

/** 同时在途的物品数；只为让「取消」能及时生效，实际速率由限流器决定 */
const WORKERS = 12;

/** 逐个物品取订单并吃单；`signal` 取消后不再发起新的请求，已取到的结果保留 */
export async function walkItemsOneByOne(
  location: MarketLocation,
  items: MarketWalkItem[],
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Map<number, MarketWalkResult>> {
  const results = new Map<number, MarketWalkResult>();
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length) {
      if (signal?.aborted) {
        return;
      }
      const item = items[next++]!;
      const orders = await getMarketOrders(location.regionId, item.typeId);
      const scope = stationScope(marketLocationFor(location, item.typeId).stationId);
      const book = buildBook(orders, { scope });
      results.set(item.typeId, {
        buy: walkOrders(book.buy, item.quantity),
        sell: walkOrders(book.sell, item.quantity),
      });
      onProgress(++done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, items.length) }, worker));
  return results;
}
