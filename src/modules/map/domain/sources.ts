/**
 * 星图的数据源注册表。每个源是一个“无参数、带自己缓存”的加载函数，
 * 返回 星系 ID → 值 的映射。新增数据源 = 在 SOURCES 里加一项，
 * 然后在 coloring.ts 的 COLORINGS 里用 `needs` 声明依赖，页面的加载、失败处理自动带上。
 * 各源自己负责缓存头、限流（走 esiFetch）和失败后不留脏缓存。
 */
import { getIndustrySystems } from '@/core/industry';
import { loadSystemPlanetRows } from '@/core/sde/systemPlanets';
import { planetKeyOfTypeID, type PlanetKey } from '@/modules/pi';
import {
  loadFactionWarfare,
  loadMarketPrices,
  loadIncursions,
  loadSovCampaigns,
  loadSovereignty,
  loadSystemJumps,
  loadSystemKills,
} from './activity';

/** 每个星系每种可殖民行星的数量（SDE 索引，不走网络请求 ESI） */
const loadPlanetTypes = async (): Promise<Map<number, Partial<Record<PlanetKey, number>>>> => {
  const out = new Map<number, Partial<Record<PlanetKey, number>>>();
  for (const [system, ...pairs] of await loadSystemPlanetRows()) {
    const counts: Partial<Record<PlanetKey, number>> = {};
    for (let i = 0; i < pairs.length; i += 2) {
      const key = planetKeyOfTypeID(pairs[i]!);
      if (key) counts[key] = (counts[key] ?? 0) + (pairs[i + 1] ?? 0);
    }
    out.set(system!, counts);
  }
  return out;
};

export const SOURCES = {
  kills: loadSystemKills,
  jumps: loadSystemJumps,
  sovereignty: loadSovereignty,
  incursions: loadIncursions,
  factionWarfare: loadFactionWarfare,
  sovCampaigns: loadSovCampaigns,
  industry: getIndustrySystems,
  planetTypes: loadPlanetTypes,
  marketPrices: loadMarketPrices,
};

export type SourceKey = keyof typeof SOURCES;
export type SourceValues = {
  [K in SourceKey]: Awaited<ReturnType<(typeof SOURCES)[K]>>;
};
export type SourceStatus = 'idle' | 'loading' | 'ready' | 'failed';
