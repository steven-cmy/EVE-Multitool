/**
 * 取价：先收集计划里会用到的全部物品（唯一物品去重），一次取价，再按档案的买 / 卖单、
 * 最优或 5% 口径折成单价表。价格表与数量计算分离，改 ME / 流程数不需要重新取价。
 */
import type { MarketStats } from '@/core/capabilities/prices/stats';
import { sidePrice, type PriceMethod } from '@/shared/market/priceMethod';
import type { RecipeBook } from './types';

/**
 * 目标全部「造」时会涉及的所有物品（目标、各级材料、发明用的数据核心）。
 * 买 / 造切换不会引入新的物品，所以改选择不用重新取价；深度和环用 visited 路径限制。
 */
export function planUniverse(
  targets: readonly number[],
  book: RecipeBook,
  maxDepth = 12,
  extra: readonly number[] = [],
): number[] {
  const seen = new Set<number>(extra);
  const walk = (typeID: number, depth: number, path: Set<number>) => {
    seen.add(typeID);
    const recipe = book.get(typeID);
    if (!recipe || depth >= maxDepth || path.has(typeID)) return;
    const next = new Set(path).add(typeID);
    for (const material of recipe.materials) {
      if (seen.has(material.typeID) && !book.has(material.typeID)) continue;
      walk(material.typeID, depth + 1, next);
    }
    for (const core of recipe.invention?.datacores ?? []) seen.add(core.typeID);
  };
  for (const target of targets) walk(target, 0, new Set());
  return [...seen];
}

export interface PriceBasisInput {
  side: 'sell' | 'buy';
  method: PriceMethod;
}

/** 单个物品的价格；没有挂单（价格为 0）返回 undefined，用于标红框与 warning */
export const priceOfStats = (stats: MarketStats | undefined, basis: PriceBasisInput): number | undefined => {
  if (!stats) return undefined;
  const value = sidePrice(stats[basis.side], basis.method);
  return value > 0 ? value : undefined;
};

/** 价格表：手改价（档案 overrides）优先，其次市场统计 */
export function buildPriceTable(
  ids: readonly number[],
  stats: ReadonlyMap<number, MarketStats>,
  basis: PriceBasisInput,
  overrides: Readonly<Record<number, number>> = {},
): Map<number, number> {
  const table = new Map<number, number>();
  for (const id of ids) {
    const manual = overrides[id];
    if (typeof manual === 'number' && manual > 0) {
      table.set(id, manual);
      continue;
    }
    const price = priceOfStats(stats.get(id), basis);
    if (price !== undefined) table.set(id, price);
  }
  return table;
}
