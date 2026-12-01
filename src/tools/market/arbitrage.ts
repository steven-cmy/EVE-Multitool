/**
 * 交易中心之间的搬运价差。纯函数，只用订单数据；不考虑航程、风险和订单最小成交量。
 *
 * - `instant`：在起点吃卖单，到终点直接卖给买单。逐档撮合，只吃还有利润的部分；付销售税。
 * - `list`：在起点按最优卖价买入，到终点按当地最优卖价挂单；付销售税和中介费。
 *   数量受起点最优价的挂单量限制，能否卖出、多久卖出都不保证。
 */
import { computeSideStats } from '@/api/market/stats';
import type { QuoteBasis, TradeMode } from './chartSettings';
import { simulateFill, type OrderBook } from './depth';
import type { TradeFees } from './fees';

export interface HubBook {
  key: string;
  book: OrderBook;
}

export interface ArbitrageOptions extends TradeFees {
  mode: TradeMode;
  /** `list` 模式的挂单价口径 */
  quoteBasis: QuoteBasis;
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

const instant = (from: HubBook, to: HubBook, options: ArbitrageOptions) => {
  const keep = 1 - options.salesTax / 100;
  const haulPerUnit = options.itemVolume * options.haulCost;
  const asks = from.book.sell.map((order) => ({ price: order.price, left: order.volume_remain }));
  const bids = to.book.buy.map((order) => ({ price: order.price, left: order.volume_remain }));

  let room = capacity(options);
  let money = options.budget > 0 ? options.budget : Number.POSITIVE_INFINITY;
  let quantity = 0;
  let cost = 0;
  let revenue = 0;
  let a = 0;
  let b = 0;

  while (a < asks.length && b < bids.length && room > 0) {
    const ask = asks[a]!;
    const bid = bids[b]!;
    if (bid.price * keep - ask.price - haulPerUnit <= 0) {
      break;
    }
    const affordable = Math.floor(money / ask.price);
    const taken = Math.min(ask.left, bid.left, room, affordable);
    if (taken <= 0) {
      break;
    }
    quantity += taken;
    cost += taken * ask.price;
    revenue += taken * bid.price * keep;
    room -= taken;
    money -= taken * ask.price;
    ask.left -= taken;
    bid.left -= taken;
    if (ask.left <= 0) a++;
    if (bid.left <= 0) b++;
  }
  return finish(from.key, to.key, quantity, cost, revenue, options);
};

const list = (from: HubBook, to: HubBook, options: ArbitrageOptions) => {
  const source = from.book.sell;
  const target = computeSideStats(to.book.sell, 'sell');
  const price = options.quoteBasis === 'best' ? target.best : target.percentile;
  const ask = computeSideStats(source, 'sell');
  const buyAt = options.quoteBasis === 'best' ? ask.best : ask.percentile;
  if (price <= 0 || buyAt <= 0) {
    return undefined;
  }
  // 起点能按这个价位附近买到的数量
  const available = source
    .filter((order) => order.price <= buyAt)
    .reduce((sum, order) => sum + order.volume_remain, 0);
  const affordable =
    options.budget > 0 ? Math.floor(options.budget / buyAt) : Number.POSITIVE_INFINITY;
  const quantity = Math.min(available, capacity(options), affordable);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return undefined;
  }
  const fill = simulateFill(source, quantity);
  const keep = 1 - (options.salesTax + options.brokerFee) / 100;
  return finish(from.key, to.key, fill.filled, fill.total, fill.filled * price * keep, options);
};

/** 所有起点 → 终点组合里有利润的，按利润从高到低 */
export function findArbitrage(hubs: HubBook[], options: ArbitrageOptions): Opportunity[] {
  const run = options.mode === 'instant' ? instant : list;
  const found: Opportunity[] = [];
  for (const from of hubs) {
    for (const to of hubs) {
      if (from.key === to.key) {
        continue;
      }
      const result = run(from, to, options);
      if (result) {
        found.push(result);
      }
    }
  }
  return found.sort((a, b) => b.profit - a.profit);
}
