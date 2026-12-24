import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router';
import type { BlueprintActivity } from '@/core/sde/types';

/**
 * 反应工具的入口：/industry?activity=reaction&blueprint=<反应配方 typeID>[&runs=流程数]。
 * - 配方（蓝图）详情页「流程」标签的反应活动：直接带 blueprint；
 * - 反应产物的详情页「工业」标签：用产物反查配方后带 blueprint。
 * 只出现在对应物品页，导航、列表、首页不加。
 */
export const isReactionActivity = (activity: BlueprintActivity): boolean => activity === 'reaction';

export const reactionLocation = (blueprintTypeID: number, runs?: number, extra?: LocationQueryRaw): RouteLocationRaw => ({
  name: 'industry',
  query: runs
    ? { activity: 'reaction', blueprint: String(blueprintTypeID), runs: String(runs), ...extra }
    : { activity: 'reaction', blueprint: String(blueprintTypeID), ...extra },
});

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);
const positive = (value: unknown): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;
};

export interface ReactionQuery {
  blueprintTypeID?: number;
  runs?: number;
}

export const parseReactionQuery = (query: Record<string, unknown>): ReactionQuery => ({
  blueprintTypeID: positive(query.blueprint),
  runs: positive(query.runs),
});
