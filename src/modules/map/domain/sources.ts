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
  loadSkyhooks,
  loadSovCampaigns,
  loadSovereignty,
  loadSystemJumps,
  loadSystemKills,
} from './activity';
import { loadAdvantage } from './advantage';
import { loadNpcDay, loadSovereigntyHistory } from './history';
import { loadSystemOres } from './ores';

/** 不能殖民的行星 */
export const DEAD_PLANETS = { shattered: 30889, scorched: 73911 };
type AnyPlanet = PlanetKey | keyof typeof DEAD_PLANETS;
const deadPlanet = (typeID: number) =>
  (Object.keys(DEAD_PLANETS) as (keyof typeof DEAD_PLANETS)[]).find(
    (key) => DEAD_PLANETS[key] === typeID,
  );

/** 每个星系每种行星的数量（SDE 索引，不走网络请求 ESI） */
const loadPlanetTypes = async (): Promise<Map<number, Partial<Record<AnyPlanet, number>>>> => {
  const out = new Map<number, Partial<Record<AnyPlanet, number>>>();
  for (const [system, ...pairs] of await loadSystemPlanetRows()) {
    const counts: Partial<Record<AnyPlanet, number>> = {};
    for (let i = 0; i < pairs.length; i += 2) {
      const key = planetKeyOfTypeID(pairs[i]!) ?? deadPlanet(pairs[i]!);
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
  advantage: () => loadAdvantage(),
  sovCampaigns: loadSovCampaigns,
  skyhooks: loadSkyhooks,
  industry: getIndustrySystems,
  planetTypes: loadPlanetTypes,
  ores: loadSystemOres,
  marketPrices: loadMarketPrices,
  npcDay: () => loadNpcDay(),
  sovChanges: () => loadSovereigntyHistory(),
};

export type SourceKey = keyof typeof SOURCES;
export type SourceValues = {
  [K in SourceKey]: Awaited<ReturnType<(typeof SOURCES)[K]>>;
};
export type SourceStatus = 'idle' | 'loading' | 'ready' | 'failed';
