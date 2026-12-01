/** 订单簿计算：异常单过滤、累计深度、吃单滑点。纯函数。 */
import type { MarketOrder } from '@/api/market/stats';

export interface OrderBook {
  /** 卖单，价格升序（最优在前） */
  sell: MarketOrder[];
  /** 买单，价格降序（最优在前） */
  buy: MarketOrder[];
}

export interface BookOptions {
  /** 只看某个空间站（交易中心模式）；不传 = 整个星域 */
  stationId?: number;
  /** 剔除偏离同侧最优价超过这个倍数的订单；不传 = 不剔除 */
  outlierFactor?: number;
}

const dropOutliers = (sorted: MarketOrder[], factor: number | undefined): MarketOrder[] => {
  const best = sorted[0]?.price;
  if (factor === undefined || best === undefined) {
    return sorted;
  }
  return sorted.filter((order) => order.price * factor >= best && order.price <= best * factor);
};

export function buildBook(orders: MarketOrder[], options: BookOptions = {}): OrderBook {
  const scoped =
    options.stationId === undefined
      ? orders
      : orders.filter((order) => order.location_id === options.stationId);
  const side = (isBuy: boolean) =>
    dropOutliers(
      scoped
        .filter((order) => order.is_buy_order === isBuy)
        .sort((a, b) => (isBuy ? b.price - a.price : a.price - b.price)),
      options.outlierFactor,
    );
  return { sell: side(false), buy: side(true) };
}

export interface Spread {
  absolute: number;
  /** 相对中间价的百分比 */
  percent: number;
  mid: number;
}

/** 卖一减买一；任一侧没有订单时返回 undefined */
export function spreadOf(bestSell: number, bestBuy: number): Spread | undefined {
  if (bestSell <= 0 || bestBuy <= 0) {
    return undefined;
  }
  const mid = (bestSell + bestBuy) / 2;
  return { absolute: bestSell - bestBuy, percent: ((bestSell - bestBuy) / mid) * 100, mid };
}

export interface DepthLevel {
  price: number;
  volume: number;
  cumulative: number;
  /** 累计金额（ISK） */
  total: number;
}

export interface DepthOptions {
  /** 只保留偏离最优价这个百分比以内的价位；0 = 不限 */
  windowPercent: number;
  /** 每侧最多几个价位；0 = 不限 */
  levels: number;
}

/** 把一侧订单（最优在前）合并成价位并累计 */
export function depthLevels(side: MarketOrder[], options: DepthOptions): DepthLevel[] {
  const best = side[0]?.price ?? 0;
  const limit = (best * options.windowPercent) / 100;
  const levels: DepthLevel[] = [];
  let cumulative = 0;
  let total = 0;

  for (const order of side) {
    if (options.windowPercent > 0 && Math.abs(order.price - best) > limit) {
      break;
    }
    cumulative += order.volume_remain;
    total += order.price * order.volume_remain;
    const last = levels[levels.length - 1];
    if (last && last.price === order.price) {
      last.volume += order.volume_remain;
      last.cumulative = cumulative;
      last.total = total;
    } else if (options.levels > 0 && levels.length >= options.levels) {
      break;
    } else {
      levels.push({ price: order.price, volume: order.volume_remain, cumulative, total });
    }
  }
  return levels;
}

export interface Fill {
  requested: number;
  filled: number;
  total: number;
  average: number;
  /** 成交到的最差价 */
  worst: number;
  best: number;
  /** 均价相对最优价差了百分之几（恒为非负） */
  slippagePercent: number;
}

/**
 * 吃单模拟：按最优价在前依次成交 `quantity` 个。
 * 买入传卖单，卖出传买单。不考虑订单的最小成交量。
 */
export function simulateFill(side: MarketOrder[], quantity: number): Fill {
  let filled = 0;
  let total = 0;
  let worst = 0;
  for (const order of side) {
    if (filled >= quantity) {
      break;
    }
    const taken = Math.min(order.volume_remain, quantity - filled);
    filled += taken;
    total += taken * order.price;
    worst = order.price;
  }
  const best = side[0]?.price ?? 0;
  const average = filled > 0 ? total / filled : 0;
  return {
    requested: quantity,
    filled,
    total,
    average,
    worst,
    best,
    slippagePercent: best > 0 && filled > 0 ? (Math.abs(average - best) / best) * 100 : 0,
  };
}
