import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router';
import { inventionLocation } from '../invention/entry';

/**
 * 逆向工程：SDE 里 T3 遗物（Ancient Relics，分类 34）本身就是带 invention 活动的“蓝图”：
 * 产物是 T3 蓝图拷贝，材料是两种数据核心，概率与产出流程数按遗物状态（完整 26% / 20 流程，
 * 残缺 21% / 10，破损 14% / 3）。所以逆向工程工具读的是遗物物品，不是蓝图。
 * 入口：/industry?activity=reverse&relic=<遗物 typeID>[&outcome=<T3 蓝图 typeID>]。
 */

/** 遗物所在的物品组：Sleeper 推进 / 电子 / 攻击 / 工程 / 防御 / 船体遗物 */
export const RELIC_GROUP_IDS: readonly number[] = [971, 990, 991, 992, 993, 997];

export const isRelicGroup = (groupID: number | undefined): boolean => groupID !== undefined && RELIC_GROUP_IDS.includes(groupID);

export const reverseLocation = (relicTypeID: number, outcome?: number, extra?: LocationQueryRaw): RouteLocationRaw => ({
  name: 'industry',
  query: outcome
    ? { ...extra, activity: 'reverse', relic: String(relicTypeID), outcome: String(outcome) }
    : { ...extra, activity: 'reverse', relic: String(relicTypeID) },
});

/** 详情页入口：来源是遗物就去逆向工程，是普通 T1 蓝图就去发明 */
export const inventionOrReverseLocation = (sourceGroupID: number | undefined, source: number, outcome?: number): RouteLocationRaw =>
  isRelicGroup(sourceGroupID) ? reverseLocation(source, outcome) : inventionLocation(source, outcome);

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);
const positive = (value: unknown): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;
};

export interface ReverseQuery {
  relic?: number;
  outcome?: number;
}

export const parseReverseQuery = (query: Record<string, unknown>): ReverseQuery => ({
  relic: positive(query.relic),
  outcome: positive(query.outcome),
});
