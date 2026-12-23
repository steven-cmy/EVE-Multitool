import type { RouteLocationRaw } from 'vue-router';

/** 从工业页带过来的当前任务：蓝图效率（反应没有），设施也改为跟随生产地点 */
export interface PlanCarry {
  me?: number;
  te?: number;
}

/**
 * 生产计划页入口：/industry/plan?add=<产物 typeID>[&qty=数量][&site=1[&me=&te=]]。
 * 只出现在对应物品的详情页和工业页里，导航、列表、首页不加（首页只有一张「生产计划」卡片）。
 */
export const planLocation = (typeID: number, quantity?: number, carry?: PlanCarry): RouteLocationRaw => ({
  name: 'industry-plan',
  query: {
    add: String(typeID),
    ...(quantity && quantity > 0 ? { qty: String(quantity) } : {}),
    ...(carry ? { site: '1' } : {}),
    ...(carry?.me !== undefined ? { me: String(carry.me) } : {}),
    ...(carry?.te !== undefined ? { te: String(carry.te) } : {}),
  },
});

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);
const positive = (value: unknown): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;
};

const level = (value: unknown, max: number): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) <= max ? Number(raw) : undefined;
};

export interface PlanQuery {
  add?: number;
  quantity?: number;
  carry?: PlanCarry;
}

export const parsePlanQuery = (query: Record<string, unknown>): PlanQuery => ({
  add: positive(query.add),
  quantity: positive(query.qty),
  carry: first(query.site) === '1' ? { me: level(query.me, 10), te: level(query.te, 20) } : undefined,
});
