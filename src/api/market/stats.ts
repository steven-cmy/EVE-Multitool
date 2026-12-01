/**
 * 市场统计的纯函数（不依赖 axios / Dexie / Vue），方便单测与以后放进 Worker。
 */

/** 只保留统计需要的字段，ESI 返回的完整订单结构可以结构化赋给它 */
export interface MarketOrder {
  is_buy_order: boolean;
  price: number;
  volume_remain: number;
  location_id: number;
  type_id: number;
}

export interface MarketSideStats {
  /** 买单 = 最高价，卖单 = 最低价 */
  best: number;
  /** 按 remaining volume 加权 */
  weightedAverage: number;
  median: number;
  /** 去除极端后的价格：买 5% / 卖 5% */
  percentile: number;
  /** 5% 价：最优的 5% 挂单**数量**的加权平均价（见 `bestVolumeAverage`） */
  fivePercent: number;
  volume: number;
  orderCount: number;
}

export interface MarketStats {
  typeId: number;
  buy: MarketSideStats;
  sell: MarketSideStats;
  fetchedAt: number;
}

/** 5% */
const PERCENTILE = 0.05;

const emptySide = (): MarketSideStats => ({
  best: 0,
  weightedAverage: 0,
  median: 0,
  percentile: 0,
  fivePercent: 0,
  volume: 0,
  orderCount: 0,
});

const medianOfSorted = (values: number[]): number => {
  const count = values.length;
  if (count === 0) {
    return 0;
  }
  const middle = Math.floor(count / 2);
  return count % 2 === 1
    ? values[middle]!
    : (values[middle - 1]! + values[middle]!) / 2;
};

/**
 * 5% 价（Janice / Fuzzwork 一类估价工具的常见口径）：订单按最优价在前排好
 * （卖单升序、买单降序），从最优价开始累计挂单数量到该侧总量的 5%
 * （最后一单只算够数的部分），取这批数量的加权平均价。不额外剔除异常单。
 */
const bestVolumeAverage = (byBestPrice: MarketOrder[], volume: number): number => {
  const target = volume * PERCENTILE;
  if (target <= 0) {
    return 0;
  }
  let remaining = target;
  let total = 0;
  for (const order of byBestPrice) {
    const taken = Math.min(order.volume_remain, remaining);
    total += order.price * taken;
    remaining -= taken;
    if (remaining <= 0) {
      break;
    }
  }
  return total / target;
};

/**
 * 计算一侧（买或卖）的统计。
 * 传进来的顺序无所谓：内部会按「最优价在前」重排（买单降序、卖单升序）。
 */
export function computeSideStats(orders: MarketOrder[], side: 'buy' | 'sell'): MarketSideStats {
  if (orders.length === 0) {
    return emptySide();
  }

  const byBestPrice = [...orders].sort((a, b) =>
    side === 'buy' ? b.price - a.price : a.price - b.price,
  );
  const prices = byBestPrice.map((order) => order.price);
  const ascending = [...prices].sort((a, b) => a - b);

  const volume = orders.reduce((sum, order) => sum + order.volume_remain, 0);
  const weightedAverage = volume
    ? orders.reduce((sum, order) => sum + order.price * order.volume_remain, 0) / volume
    : 0;

  // 从最优价一侧数 5%：买 = 从最高价往下、卖 = 从最低价往上
  const percentileIndex = Math.floor((prices.length - 1) * PERCENTILE);

  return {
    best: prices[0]!,
    weightedAverage,
    median: medianOfSorted(ascending),
    percentile: prices[percentileIndex]!,
    fivePercent: bestVolumeAverage(byBestPrice, volume),
    volume,
    orderCount: orders.length,
  };
}

/**
 * 汇总一个物品的买卖统计。
 * `stationId` 有值时只统计该空间站的订单（交易中心模式）；否则用整个星域。
 */
export function computeStats(
  typeId: number,
  orders: MarketOrder[],
  stationId?: number,
): MarketStats {
  const scoped =
    stationId === undefined ? orders : orders.filter((order) => order.location_id === stationId);

  return {
    typeId,
    buy: computeSideStats(scoped.filter((order) => order.is_buy_order), 'buy'),
    sell: computeSideStats(scoped.filter((order) => !order.is_buy_order), 'sell'),
    fetchedAt: Date.now(),
  };
}
