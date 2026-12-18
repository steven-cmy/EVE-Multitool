import {
  getMarketSource,
  getMarketStatsBatch,
  getReferencePrices,
} from '@/core/capabilities/prices';
import { DEFAULT_HUB_KEY, getTradeHub } from '@/core/capabilities/prices/hubs';
import type { OnProgress } from './progress';
import type { BattleKillmail, KillValueSource } from './types';

/**
 * 击杀的 ISK，按下面的顺序取：
 * 1. 有 zkb（含后端库里缓存的）：直接用 zKill 的 `totalValue`，不再按物品查价；
 * 2. 没有 zkb、有物品清单（后端击杀库给的）：舰体加全部物品乘 Jita 卖价（没有卖价用买价）。
 *    要全部有价才算数，不拿 0 或舰体均价拼凑；
 * 3. 没有清单、或清单里有物品取不到价：舰体的 ESI 平均价，界面标「估算」。
 *
 * 价格数据源不支持批量（后端不可用，只能逐个物品请求 ESI）时不去取物品价格，
 * 免得一个窗口发出几千个请求。
 *
 * 取到的价格在同一个战报页面里一直有效，离开页面或超过 6 小时才失效。
 */
const TTL_MS = 6 * 3_600_000;

let prices = new Map<number, number>();
/** 查过、市场上没有价的类型：有效期内不重复查 */
let unpriced = new Set<number>();
let pricesAt = 0;
let hulls = new Map<number, number>();
let hullsAt = 0;

/** 舰体平均价（参考价），没有时为 0 */
export const estimateShipValue = (shipTypeID: number): number => hulls.get(shipTypeID) ?? 0;

/** 按物品清单估价；没有清单、或舰体和物品里有一项没有价格时为 `undefined` */
export function estimateKillValue(kill: BattleKillmail): number | undefined {
  if (!kill.items) {
    return undefined;
  }
  let total = prices.get(kill.victim.shipTypeID);
  if (total === undefined) return undefined;
  for (const item of kill.items) {
    const price = prices.get(item.typeID);
    if (price === undefined) return undefined;
    total += price * item.quantity;
  }
  return total;
}

/** 这封击杀的 ISK 来自哪里 */
export function killValueSource(
  kill: BattleKillmail,
  shipValue: (shipTypeID: number) => number = estimateShipValue,
): KillValueSource {
  if (kill.zkb) return 'zkb';
  if (estimateKillValue(kill) !== undefined) return 'items';
  return shipValue(kill.victim.shipTypeID) > 0 ? 'estimate' : 'none';
}

/** 这封击杀的 ISK 是不是按舰体均价估的 */
export const isEstimated = (kill: { valueSource?: KillValueSource }): boolean =>
  kill.valueSource === 'estimate';

/** 测试或换数据源时直接给价格表 */
export function setKillPrices(
  values: Map<number, number>,
  hullValues: Map<number, number> = values,
): void {
  prices = new Map(values);
  unpriced = new Set();
  pricesAt = Date.now();
  hulls = hullValues;
  hullsAt = Date.now();
}

/** 离开战报页时丢掉物品价格 */
export function resetKillPrices(): void {
  prices = new Map();
  unpriced = new Set();
  pricesAt = 0;
}

const jita = () => {
  const hub = getTradeHub(DEFAULT_HUB_KEY);
  return hub
    ? { regionId: hub.regionId, stationId: hub.stationId }
    : { regionId: 10000002, stationId: 60003760 };
};

async function load(kills: BattleKillmail[], onProgress?: OnProgress): Promise<void> {
  if (!hullsAt || Date.now() - hullsAt > TTL_MS) {
    try {
      const refs = await getReferencePrices();
      hulls = new Map(
        [...refs.values()].map((ref) => [ref.typeId, ref.averagePrice || ref.adjustedPrice || 0]),
      );
      hullsAt = Date.now();
    } catch {
      // 估价只是辅助
    }
  }

  if (pricesAt && Date.now() - pricesAt > TTL_MS) resetKillPrices();
  const types = new Set<number>();
  for (const kill of kills) {
    if (!kill.items) continue;
    types.add(kill.victim.shipTypeID);
    for (const item of kill.items) types.add(item.typeID);
  }
  const wanted = [...types].filter((id) => !prices.has(id) && !unpriced.has(id));
  if (wanted.length === 0 || !getMarketSource().capabilities.batchStats) {
    return;
  }
  // 进度按要查价的物品种类算：价格一批批回来，到齐了这些击杀才估得出
  const report = (done: number) =>
    onProgress?.({ stage: 'values', done, total: wanted.length, kills: kills.length });
  report(0);
  try {
    const stats = await getMarketStatsBatch(jita(), wanted, report);
    report(wanted.length);
    for (const typeId of wanted) {
      const stat = stats.get(typeId);
      const price = stat ? stat.sell.best || stat.buy.best || 0 : 0;
      if (price > 0) prices.set(typeId, price);
      else unpriced.add(typeId);
    }
    pricesAt ||= Date.now();
  } catch {
    // 取不到价格就按舰体均价算，并标成估算
  }
}

/** 估价前调用：把缺 zkb 的击杀需要的价格取到手（失败时静默，估价会退回舰体均价） */
export async function ensureKillValues(
  kills: BattleKillmail[],
  onProgress?: OnProgress,
): Promise<void> {
  const bare = kills.filter((kill) => !kill.zkb);
  if (bare.length === 0) return;
  await load(bare, onProgress);
}

/** 这批击杀里有没有需要我们自己估价的（缺 zkb） */
export const needsEstimate = (kills: BattleKillmail[]): boolean => kills.some((kill) => !kill.zkb);
