import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router';
import type { BlueprintActivity } from '@/core/sde/types';
import type { ResearchKind } from './research';

/**
 * 蓝图详情页「流程」标签的研究入口：/industry?activity=research&blueprint=<蓝图 typeID>[&kind=material|time]。
 * 只有蓝图物品且蓝图有研究活动时才显示入口；导航、列表、首页不加。
 */
export const researchActivityKind = (activity: BlueprintActivity): ResearchKind | undefined =>
  activity === 'research_material' ? 'material' : activity === 'research_time' ? 'time' : undefined;

export const researchLocation = (blueprintTypeID: number, kind?: ResearchKind, extra?: LocationQueryRaw): RouteLocationRaw => ({
  name: 'industry',
  query: kind ? { activity: 'research', blueprint: String(blueprintTypeID), kind, ...extra } : { activity: 'research', blueprint: String(blueprintTypeID), ...extra },
});

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);

/** 非负整数（0 有效：ME / TE 可以是 0） */
const level = (value: unknown, max: number): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) ? Math.min(max, Number(raw)) : undefined;
};

export interface ResearchQuery {
  blueprintTypeID?: number;
  kind?: ResearchKind;
  /** 从别的活动切过来时带的 ME / TE：当前等级 */
  me?: number;
  te?: number;
  /** 回本分析的流程数 */
  runs?: number;
}

export const parseResearchQuery = (query: Record<string, unknown>): ResearchQuery => {
  const raw = first(query.blueprint);
  const id = raw && /^\d+$/.test(raw) ? Number(raw) : undefined;
  const kind = first(query.kind);
  return {
    blueprintTypeID: id && id > 0 ? id : undefined,
    kind: kind === 'material' || kind === 'time' ? kind : undefined,
    me: level(query.me, 10),
    te: level(query.te, 20),
    runs: level(query.runs, 1_000_000) || undefined,
  };
};
