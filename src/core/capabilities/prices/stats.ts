/**
 * 市场统计的纯函数（不依赖 axios / Dexie / Vue），方便单测与以后放进 Worker。
 */


import type { RegionalAverage } from './source';
/** 只保留统计需要的字段，ESI 返回的完整订单结构可以结构化赋给它 */
export interface MarketOrder {
  is_buy_order: boolean;
  price: number;
  volume_remain: number;
  location_id: number;
  type_id: number;
  /** 以下字段 ESI 订单都带，统计用不到，逐单列表（订单页）才读 */
  order_id?: number;
  issued?: string;
  duration?: number;
  range?: string;
  min_volume?: number;
  volume_total?: number;
  system_id?: number;
  /** 来自订单快照而不是实时数据（全宇宙列表） */
  snapshot?: boolean;
  /** 公开合同（市场页的订单列表；用户打开开关后也进市场页的统计） */
  contract?: {
    id: number;
    isCopy: boolean;
    runs?: number;
    me?: number;
    te?: number;
    expires: string;
    /** 数据快照时间（毫秒） */
    snapshotAt: number;
  };
}

export interface MarketSideStats {
  /** 买单 = 最高价，卖单 = 最低价 */
  best: number;
  /** 按 remaining volume 加权 */
  weightedAverage: number;
  median: number;
  /** 5% 价：剔除垃圾单后，最优的 5% 挂单**数量**的加权平均价（见 `bestVolumeAverage`） */
  percentile: number;
  volume: number;
  orderCount: number;
}

export interface MarketStats {
  typeId: number;
  buy: MarketSideStats;
  sell: MarketSideStats;
  fetchedAt: number;
  /** 最近一个完整交易日的星域均价；只有自建后端的统计带，没有数据时为 null */
  regionalAverage?: RegionalAverage | null;
}

/** 5% */
const PERCENTILE = 0.05;

const emptySide = (): MarketSideStats => ({
  best: 0,
  weightedAverage: 0,
  median: 0,
  percentile: 0,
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

/** 偏离最优价超过这个倍数的订单视为垃圾单，不计入 5% 价 */
const OUTLIER_FACTOR = 10;

/**
 * 5% 价：订单按最优价在前排好（卖单升序、买单降序），先剔除偏离最优价 10 倍以上的
 * 垃圾单（买单低于最高价的 1/10、卖单高于最低价的 10 倍），再从最优价开始累计挂单数量
 * 到剩余总量的 5%（最后一单只算够数的部分），取这批数量的加权平均价。
 * 不剔除的话，一张超大量的超低价买单会占满前 5%，把价格拉到接近 0。
 */
const bestVolumeAverage = (byBestPrice: MarketOrder[]): number => {
  const best = byBestPrice[0]?.price ?? 0;
  const kept = byBestPrice.filter(
    (order) => order.price * OUTLIER_FACTOR >= best && order.price <= best * OUTLIER_FACTOR,
  );
  const target = kept.reduce((sum, order) => sum + order.volume_remain, 0) * PERCENTILE;
  if (target <= 0) {
    return 0;
  }
  let remaining = target;
  let total = 0;
  for (const order of kept) {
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

  return {
    best: prices[0]!,
    weightedAverage,
    median: medianOfSorted(ascending),
    percentile: bestVolumeAverage(byBestPrice),
    volume,
    orderCount: orders.length,
  };
}

/**
 * 汇总一个物品的买卖统计。
 * `stationId` 有值时只统计该空间站的订单（交易中心模式）；`systemId` 有值时只统计该星系的订单；否则用整个星域。
 */
export function computeStats(
  typeId: number,
  orders: MarketOrder[],
  stationId?: number,
  systemId?: number,
): MarketStats {
  const scoped =
    stationId !== undefined
      ? orders.filter((order) => order.location_id === stationId)
      : systemId !== undefined
        ? orders.filter((order) => order.system_id === systemId)
        : orders;

  return {
    typeId,
    buy: computeSideStats(scoped.filter((order) => order.is_buy_order), 'buy'),
    sell: computeSideStats(scoped.filter((order) => !order.is_buy_order), 'sell'),
    fetchedAt: Date.now(),
  };
}
