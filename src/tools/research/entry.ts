import type { RouteLocationRaw } from 'vue-router';
import type { BlueprintActivity } from '@/api/sde/types';
import type { ResearchKind } from './research';

/**
 * 蓝图详情页「流程」标签的研究入口：/industry?activity=research&blueprint=<蓝图 typeID>[&kind=material|time]。
 * 只有蓝图物品且蓝图有研究活动时才显示入口；导航、列表、首页不加。
 */
export const researchActivityKind = (activity: BlueprintActivity): ResearchKind | undefined =>
  activity === 'research_material' ? 'material' : activity === 'research_time' ? 'time' : undefined;

export const researchLocation = (blueprintTypeID: number, kind?: ResearchKind): RouteLocationRaw => ({
  name: 'industry',
  query: kind ? { activity: 'research', blueprint: String(blueprintTypeID), kind } : { activity: 'research', blueprint: String(blueprintTypeID) },
});

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);

export interface ResearchQuery {
  blueprintTypeID?: number;
  kind?: ResearchKind;
}

export const parseResearchQuery = (query: Record<string, unknown>): ResearchQuery => {
  const raw = first(query.blueprint);
  const id = raw && /^\d+$/.test(raw) ? Number(raw) : undefined;
  const kind = first(query.kind);
  return {
    blueprintTypeID: id && id > 0 ? id : undefined,
    kind: kind === 'material' || kind === 'time' ? kind : undefined,
  };
};
