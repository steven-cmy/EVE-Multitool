import type { RouteLocationRaw } from 'vue-router';
import type { BlueprintActivity } from '@/api/sde/types';

/**
 * 蓝图详情页「流程」标签的复制入口：/industry?activity=copying&blueprint=<蓝图 typeID>[&runs=每份流程数][&copies=份数]。
 * 只有蓝图物品且蓝图有拷贝活动时才显示入口；导航、列表、首页不加。
 */
export const isCopyingActivity = (activity: BlueprintActivity): boolean => activity === 'copying';

export const copyingLocation = (blueprintTypeID: number): RouteLocationRaw => ({
  name: 'industry',
  query: { activity: 'copying', blueprint: String(blueprintTypeID) },
});

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);
const positive = (value: unknown): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;
};

export interface CopyingQuery {
  blueprintTypeID?: number;
  runs?: number;
  copies?: number;
}

export const parseCopyingQuery = (query: Record<string, unknown>): CopyingQuery => ({
  blueprintTypeID: positive(query.blueprint),
  runs: positive(query.runs),
  copies: positive(query.copies),
});
