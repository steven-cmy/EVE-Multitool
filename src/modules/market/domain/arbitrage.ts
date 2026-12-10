/**
 * 交易中心之间的搬运价差。纯函数，只用订单数据；不考虑航程、风险和订单最小成交量。
 *
 * 起点和终点各有一个价格口径（买单/卖单 × 最优价/5% 价）：
 * - 起点卖单：直接吃卖单，成本按订单簿逐档撮合；起点买单：挂买单，按口径价格买入，付中介费。
 * - 终点买单：直接卖给买单，付销售税；终点卖单：挂卖单，按口径价格卖出，付销售税和中介费。
 * 数量取起点（和直接成交的终点）在口径价位及更优处的挂单量，再受货舱和本金限制；
 * 挂单卖出能否成交、多久成交都不保证。
 */
import { computeSideStats } from '@/core/capabilities/prices/stats';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { basisMethod, basisSide, type PriceBasis } from '@/shared/market/priceBasis';
import { sidePrice } from '@/shared/market/priceMethod';
import { simulateFill, type OrderBook } from './depth';
import type { TradeFees } from './fees';

export interface HubBook {
  key: string;
  book: OrderBook;
}

export interface ArbitrageOptions extends TradeFees {
  /** 起点买入的价格口径 */
  fromBasis: PriceBasis;
  /** 终点卖出的价格口径 */
  toBasis: PriceBasis;
  /** 货舱 m³；0 = 不限 */
  cargo: number;
  /** 单个物品的打包体积 m³ */
  itemVolume: number;
  /** 每 m³ 运费（ISK） */
  haulCost: number;
  /** 本金上限（ISK）；0 = 不限 */
  budget: number;
  /** 利润率下限（%） */
  minMargin: number;
}

export interface Opportunity {
  from: string;
  to: string;
  quantity: number;
  buyPrice: number;
  sellPrice: number;
  cost: number;
  profit: number;
  /** 利润 / (货款 + 运费) */
  margin: number;
  volume: number;
}

const capacity = (options: ArbitrageOptions): number =>
  options.cargo > 0 && options.itemVolume > 0
    ? Math.floor(options.cargo / options.itemVolume)
    : Number.POSITIVE_INFINITY;

const finish = (
  from: string,
  to: string,
  quantity: number,
  cost: number,
  revenue: number,
  options: ArbitrageOptions,
): Opportunity | undefined => {
  if (quantity <= 0 || cost <= 0) {
    return undefined;
  }
  const volume = quantity * options.itemVolume;
  const haul = volume * options.haulCost;
  const profit = revenue - cost - haul;
  const margin = (profit / (cost + haul)) * 100;
  if (profit <= 0 || margin < options.minMargin) {
    return undefined;
  }
  return {
    from,
    to,
    quantity,
    buyPrice: cost / quantity,
    sellPrice: revenue / quantity,
    cost,
    profit,
    margin,
    volume,
  };
};

/** 订单簿在某个口径下的单价；该侧没有订单时为 0 */
export const bookPrice = (book: OrderBook, basis: PriceBasis): number => {
  const side = basisSide(basis);
  return sidePrice(computeSideStats(book[side], side), basisMethod(basis));
};

/** 该侧在 price 及更优价位上的挂单总量 */
const depthAt = (orders: MarketOrder[], side: 'buy' | 'sell', price: number): number =>
  orders
    .filter((order) => (side === 'sell' ? order.price <= price : order.price >= price))
    .reduce((sum, order) => sum + order.volume_remain, 0);

const route = (from: HubBook, to: HubBook, options: ArbitrageOptions) => {
  const fromSide = basisSide(options.fromBasis);
  const toSide = basisSide(options.toBasis);
  const buyAt = bookPrice(from.book, options.fromBasis);
  const sellAt = bookPrice(to.book, options.toBasis);
  if (buyAt <= 0 || sellAt <= 0) {
    return undefined;
  }
  const affordable =
    options.budget > 0 ? Math.floor(options.budget / buyAt) : Number.POSITIVE_INFINITY;
  const takerOut = toSide === 'buy';
  const quantity = Math.min(
    depthAt(from.book[fromSide], fromSide, buyAt),
    takerOut ? depthAt(to.book.buy, 'buy', sellAt) : Number.POSITIVE_INFINITY,
    capacity(options),
    affordable,
  );
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return undefined;
  }
  const brokerIn = fromSide === 'buy' ? options.brokerFee / 100 : 0;
  const brokerOut = takerOut ? 0 : options.brokerFee / 100;
  let filled = quantity;
  let cost = quantity * buyAt;
  if (fromSide === 'sell') {
    const fill = simulateFill(from.book.sell, quantity);
    filled = fill.filled;
    cost = fill.total;
  }
  const keep = 1 - options.salesTax / 100 - brokerOut;
  return finish(from.key, to.key, filled, cost * (1 + brokerIn), filled * sellAt * keep, options);
};

/** 所有起点 → 终点组合里有利润的，按利润从高到低 */
export function findArbitrage(hubs: HubBook[], options: ArbitrageOptions): Opportunity[] {
  const found: Opportunity[] = [];
  for (const from of hubs) {
    for (const to of hubs) {
      if (from.key === to.key) {
        continue;
      }
      const result = route(from, to, options);
      if (result) {
        found.push(result);
      }
    }
  }
  return found.sort((a, b) => b.profit - a.profit);
}
