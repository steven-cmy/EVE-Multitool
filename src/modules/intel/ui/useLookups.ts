import { computed, ref, type Ref } from 'vue';
import type { ZkillStats } from '@/core/capabilities/kills/zkill';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { resolveEntityNames } from '@/core/esi/entityNames';
import { getSystemRow, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { npcEntityName } from '@/core/sde/npcNames';
import { listRegions, pickLocale, type SdeRegion } from '@/core/sde';
import {
  killsCoverage,
  loadOwnKills,
  loadZkillKills,
  WINDOW_DAYS,
  type Coverage,
} from '../domain/api';
import { mergeKills, topCounts, type Count, type EntityKind } from '../domain/stats';

/** 一块数据：读取中、结果、或失败；`at` 是数据截止时间 */
export interface Block<T> {
  loading: boolean;
  failed: boolean;
  data?: T;
  at?: number;
}

export const pending = <T>(): Block<T> => ({ loading: true, failed: false });
export const done = <T>(data: T, at = Date.now()): Block<T> => ({
  loading: false,
  failed: false,
  data,
  at,
});
export const broken = <T>(): Block<T> => ({ loading: false, failed: true });

export interface KillData {
  kills: BattleKillmail[];
  /** 本站击杀库覆盖的时间段；没用上库时没有 */
  coverage?: Coverage;
  truncated: boolean;
  /** zKill 那一页是否读到了 */
  zkill: boolean;
}

export interface Tops {
  ships: Count[];
  systems: Count[];
  regions: Count[];
}

/** 击杀样本：zKill 一页 + 本站击杀库；两边都读不到返回 undefined */
export async function loadSample(kind: EntityKind, id: number): Promise<KillData | undefined> {
  const coverage = await killsCoverage();
  const [recent, own] = await Promise.all([
    loadZkillKills(kind, id).catch(() => undefined),
    // 军团和联盟页的建制弹窗要看损失的装配
    coverage ? loadOwnKills(kind, id, coverage, undefined, kind !== 'character') : undefined,
  ]);
  if (!recent && !own) return undefined;
  const since = Date.now() - WINDOW_DAYS * 86_400_000;
  return {
    kills: mergeKills(id, since, [own?.kills ?? [], recent ?? []], `${kind}ID`),
    coverage: own ? coverage : undefined,
    truncated: own?.truncated ?? false,
    zkill: !!recent,
  };
}

export function useLookups(lang: Ref<string>, stats: Ref<Block<ZkillStats>>) {
  const names = ref(new Map<number, string>());
  const systems = ref(new Map<number, SdeSystemSearchRow>());
  const regions = ref(new Map<number, SdeRegion>());

  const resolveNames = async (ids: (number | undefined)[]) => {
    const found = await resolveEntityNames(ids.filter((x): x is number => !!x));
    names.value = new Map([...names.value, ...found]);
  };

  /** 星系索引是本地一张表，逐个查不发请求 */
  const resolveSystems = async (ids: number[]) => {
    const rows = await Promise.all([...new Set(ids)].map((system) => getSystemRow(system)));
    const next = new Map(systems.value);
    for (const row of rows) if (row) next.set(row[0], row);
    systems.value = next;
    if (!regions.value.size) {
      regions.value = new Map((await listRegions()).map((region) => [region.regionID, region]));
    }
  };

  /** zKill 统计里出现的星系要查星域 */
  const resolveStatsSystems = async (data: ZkillStats) => {
    const list = data.topAllTime?.find((top) => top.type === 'system')?.data ?? [];
    await resolveSystems(list.flatMap((e) => (e.solarSystemID ? [e.solarSystemID] : [])));
  };

  /** 样本里出现过的星系都查一遍星域和安等（本地索引，不发请求） */
  const resolveSampleSystems = (kills: BattleKillmail[]) =>
    resolveSystems(kills.map((kill) => kill.solarSystemID));
  const regionOf = (system: number) => systems.value.get(system)?.[3];
  const securityOf = (system: number) => systems.value.get(system)?.[4];

  const nameOf = (entity: number) =>
    npcEntityName(entity, lang.value) ?? names.value.get(entity) ?? String(entity);
  const systemName = (system: number) => {
    const row = systems.value.get(system);
    return row ? systemRowName(row, lang.value) : String(system);
  };
  const regionName = (region: number) =>
    pickLocale(regions.value.get(region)?.name, lang.value) || String(region);

  /** zKill 全时段的常用船和常去星系；星域由它给的前 100 个星系汇总 */
  const tops = computed<Tops>(() => {
    const lists = stats.value.data?.topAllTime ?? [];
    const of = (type: string) => lists.find((top) => top.type === type)?.data ?? [];
    const ships = of('ship')
      .flatMap((e) => (e.shipTypeID ? [{ id: e.shipTypeID, count: e.kills }] : []))
      .slice(0, 10);
    const all = of('system').flatMap((e) =>
      e.solarSystemID ? [{ id: e.solarSystemID, count: e.kills }] : [],
    );
    const byRegion = new Map<number, number>();
    for (const entry of all) {
      const region = systems.value.get(entry.id)?.[3];
      if (region) byRegion.set(region, (byRegion.get(region) ?? 0) + entry.count);
    }
    return { ships, systems: all.slice(0, 10), regions: topCounts(byRegion, 10) };
  });

  return {
    resolveNames,
    resolveSystems,
    resolveStatsSystems,
    resolveSampleSystems,
    regionOf,
    securityOf,
    nameOf,
    systemName,
    regionName,
    tops,
  };
}
