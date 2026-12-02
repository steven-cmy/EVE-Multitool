import type { RouteLocationRaw } from 'vue-router';

/**
 * 生产计划页入口：/industry/plan?add=<产物 typeID>[&qty=数量]。
 * 只出现在对应物品的详情页里，导航、列表、首页不加（首页只有一张「生产计划」卡片）。
 */
export const planLocation = (typeID: number, quantity?: number): RouteLocationRaw => ({
  name: 'industry-plan',
  query: quantity && quantity > 0 ? { add: String(typeID), qty: String(quantity) } : { add: String(typeID) },
});

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);
const positive = (value: unknown): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;
};

export interface PlanQuery {
  add?: number;
  quantity?: number;
}

export const parsePlanQuery = (query: Record<string, unknown>): PlanQuery => ({
  add: positive(query.add),
  quantity: positive(query.qty),
});
