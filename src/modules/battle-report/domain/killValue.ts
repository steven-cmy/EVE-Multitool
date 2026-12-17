import { getMarketSource, getMarketStatsBatch, getReferencePrices } from '@/core/capabilities/prices';
import { DEFAULT_HUB_KEY, getTradeHub } from '@/core/capabilities/prices/hubs';
import type { OnProgress } from './progress';
import type { BattleKillmail } from './types';

/**
 * 击杀的 ISK：用击杀邮件里的全部物品（舰体 + 装备 + 货舱，摧毁加掉落）乘以我们自己的价格，
 * 默认 Jita 最优卖价（走后端的价格缓存）。zKill 给的 `totalValue` 只在我们算不出来时兜底。
 *
 * - 有物品清单（后端击杀库给的）的击杀：按上面的方式算；
 * - 没有清单也没有 zkb 的击杀：只能用舰体的 ESI 平均价（下限）；
 * - 价格数据源不支持批量（后端不可用，只能逐个物品请求 ESI）时不去取物品价格，
 *   免得一个窗口发出几千个请求：这时有 zkb 的用 zkb，没有的用舰体平均价。
 */
const TTL_MS = 5 * 60_000;
const HULL_TTL_MS = 6 * 3_600_000;

let prices = new Map<number, number>();
let pricesAt = 0;
let hulls = new Map<number, number>();
let hullsAt = 0;
let loading: Promise<void> | undefined;

/** 舰体平均价（参考价），没有时为 0 */
export const estimateShipValue = (shipTypeID: number): number => hulls.get(shipTypeID) ?? 0;

/** 按物品清单估价；没有清单、或清单里的物品还没有价格时为 `undefined` */
export function estimateKillValue(kill: BattleKillmail): number | undefined {
  if (!kill.items) {
    return undefined;
  }
  let total = prices.get(kill.victim.shipTypeID) ?? estimateShipValue(kill.victim.shipTypeID);
  for (const item of kill.items) {
    total += (prices.get(item.typeID) ?? 0) * item.quantity;
  }
  return total > 0 ? total : undefined;
}

/** 测试或换数据源时直接给价格表 */
export function setKillPrices(values: Map<number, number>, hullValues: Map<number, number> = values): void {
  prices = values;
  pricesAt = Date.now();
  hulls = hullValues;
  hullsAt = Date.now();
}

const jita = () => {
  const hub = getTradeHub(DEFAULT_HUB_KEY);
  return hub ? { regionId: hub.regionId, stationId: hub.stationId } : { regionId: 10000002, stationId: 60003760 };
};

async function load(kills: BattleKillmail[], onProgress?: OnProgress): Promise<void> {
  const needHulls = kills.some((kill) => !kill.zkb || kill.items);
  if (needHulls && (!hullsAt || Date.now() - hullsAt > HULL_TTL_MS)) {
    try {
      const refs = await getReferencePrices();
      hulls = new Map([...refs.values()].map((ref) => [ref.typeId, ref.averagePrice || ref.adjustedPrice || 0]));
      hullsAt = Date.now();
    } catch {
      // 估价只是辅助
    }
  }

  const types = new Set<number>();
  for (const kill of kills) {
    if (!kill.items) continue;
    types.add(kill.victim.shipTypeID);
    for (const item of kill.items) types.add(item.typeID);
  }
  const wanted = [...types].filter((id) => !prices.has(id) || Date.now() - pricesAt > TTL_MS);
  if (wanted.length === 0 || !getMarketSource().capabilities.batchStats) {
    return;
  }
  // 进度按要查价的物品种类算：价格一批批回来，到齐了这些击杀才估得出
  const report = (done: number, total?: number) =>
    onProgress?.({ stage: 'values', done, total, kills: kills.length });
  report(0);
  try {
    const stats = await getMarketStatsBatch(jita(), wanted, report);
    report(wanted.length, wanted.length);
    const next = Date.now() - pricesAt > TTL_MS ? new Map<number, number>() : new Map(prices);
    for (const [typeId, stat] of stats) {
      const price = stat.sell.best || stat.buy.best || 0;
      if (price > 0) next.set(typeId, price);
    }
    prices = next;
    pricesAt = Date.now();
  } catch {
    // 取不到价格就按兜底值算
  }
}

/** 估价前调用：把这批击杀需要的价格取到手（失败时静默，估价会退回兜底值） */
export async function ensureKillValues(
  kills: BattleKillmail[],
  onProgress?: OnProgress,
): Promise<void> {
  if (!needsEstimate(kills)) return;
  const run = load(kills, onProgress);
  loading = run;
  try {
    await run;
  } finally {
    if (loading === run) loading = undefined;
  }
}

/** 窗口里有没有需要我们自己估价的击杀（有物品清单，或缺 zkb） */
export const needsEstimate = (kills: BattleKillmail[]): boolean => kills.some((kill) => kill.items || !kill.zkb);
