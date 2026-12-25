import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router';
import type { BlueprintActivity } from '@/core/sde/types';

/**
 * 发明工具的入口：/industry?activity=invention&blueprint=<T1 蓝图 typeID>[&outcome=<要发明的 T2 蓝图 typeID>]。
 * - T1 蓝图详情页「流程」标签的发明活动：直接带 blueprint；
 * - T2 蓝图 / T2 物品详情页：用蓝图表反查能发明它的 T1 蓝图，带 blueprint + outcome。
 * 只出现在对应物品页，导航、列表、首页不加。
 */
export const isInventionActivity = (activity: BlueprintActivity): boolean => activity === 'invention';

export const inventionLocation = (blueprintTypeID: number, outcome?: number, extra?: LocationQueryRaw): RouteLocationRaw => ({
  name: 'industry',
  query: outcome
    ? { activity: 'invention', blueprint: String(blueprintTypeID), outcome: String(outcome), ...extra }
    : { activity: 'invention', blueprint: String(blueprintTypeID), ...extra },
});

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);
const positive = (value: unknown): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;
};

export interface InventionQuery {
  blueprintTypeID?: number;
  outcome?: number;
}

export const parseInventionQuery = (query: Record<string, unknown>): InventionQuery => ({
  blueprintTypeID: positive(query.blueprint),
  outcome: positive(query.outcome),
});
