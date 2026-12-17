import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import type { ZkillStats } from '@/core/capabilities/kills/zkill';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { resolveEntityNames } from '@/core/esi/entityNames';
import { getSystemRow, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { listRegions, pickLocale, type SdeRegion } from '@/core/sde';
import {
  IntelError,
  killsCoverage,
  loadCharacter,
  loadCorpHistory,
  loadOwnKills,
  loadStats,
  loadSystemKills,
  loadZkillKills,
  WINDOW_DAYS,
  type CharacterPublic,
  type CorpHistoryEntry,
  type Coverage,
} from '../domain/api';
import { comparisonSystems, similarPilots, type Candidate } from '../domain/similarity';
import { associations, mergeKills, tenures, topCounts } from '../domain/stats';

/** 一块数据：读取中、结果、或失败；`at` 是数据截止时间 */
export interface Block<T> {
  loading: boolean;
  failed: boolean;
  data?: T;
  at?: number;
}

const pending = <T>(): Block<T> => ({ loading: true, failed: false });
const done = <T>(data: T, at = Date.now()): Block<T> => ({
  loading: false,
  failed: false,
  data,
  at,
});
const broken = <T>(): Block<T> => ({ loading: false, failed: true });

export interface KillData {
  kills: BattleKillmail[];
  /** 本站击杀库覆盖的时间段；没用上库时没有 */
  coverage?: Coverage;
  truncated: boolean;
  /** zKill 那一页是否读到了 */
  zkill: boolean;
}

export interface SimilarData {
  candidates: Candidate[];
  systems: number[];
  coverage: Coverage;
  /** 击杀太多、没能读全而跳过的星系 */
  skipped: number[];
}

export function useIntel(id: Ref<number | undefined>, lang: Ref<string>) {
  const character = shallowRef<Block<CharacterPublic>>(pending());
  const history = shallowRef<Block<CorpHistoryEntry[]>>(pending());
  const stats = shallowRef<Block<ZkillStats>>(pending());
  const kills = shallowRef<Block<KillData>>(pending());
  /** data 为 undefined 且没失败：数据不足或击杀库不可用 */
  const similar = shallowRef<Block<SimilarData>>(pending());
  const notFound = ref(false);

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

  let run = 0;

  const loadSimilar = async (
    characterID: number,
    sample: BattleKillmail[],
    coverage: Coverage | undefined,
    current: () => boolean,
  ) => {
    // 相似度只在本站击杀库里算
    const ownSample = coverage
      ? sample.filter((kill) => Date.parse(kill.time) >= coverage.fromMs)
      : [];
    const compared = comparisonSystems(ownSample);
    if (!coverage || !compared.length) {
      similar.value = { loading: false, failed: false, at: coverage?.toMs };
      return;
    }
    // 最多 MAX_SYSTEMS 个请求；后端没有一次取多个星系的接口
    const windows = await Promise.all(compared.map((system) => loadSystemKills(system, coverage)));
    if (!current()) return;
    const usable = compared.filter((_, i) => windows[i] && !windows[i]!.truncated);
    if (!usable.length) {
      similar.value = broken();
      return;
    }
    const candidates = similarPilots(
      characterID,
      ownSample,
      windows.flatMap((w) => (w && !w.truncated ? w.kills : [])),
      usable,
    );
    await Promise.all([
      resolveNames(candidates.map((c) => c.characterID)),
      resolveSystems(compared),
    ]);
    if (!current()) return;
    similar.value = done(
      {
        candidates,
        systems: usable,
        coverage,
        skipped: compared.filter((system) => !usable.includes(system)),
      },
      coverage.toMs,
    );
  };

  const load = async (characterID: number) => {
    const mine = ++run;
    const current = () => mine === run;
    notFound.value = false;
    character.value = pending();
    history.value = pending();
    stats.value = pending();
    kills.value = pending();
    similar.value = pending();

    // 头部和雇佣记录（ESI）
    const publicData = loadCharacter(characterID).then(
      async (data) => {
        if (!current()) return;
        character.value = done(data);
        await resolveNames([data.corporation_id, data.alliance_id]);
      },
      (error) => {
        if (!current()) return;
        notFound.value = error instanceof IntelError && error.kind === 'notFound';
        character.value = broken();
      },
    );
    const historyData = loadCorpHistory(characterID).then(
      async (data) => {
        if (!current()) return;
        history.value = done(data);
        await resolveNames(data.map((entry) => entry.corporation_id));
      },
      () => {
        if (current()) history.value = broken();
      },
    );

    // zKill 统计
    const statsData = loadStats(characterID).then(
      async (data) => {
        if (!current()) return;
        stats.value = done(data, data.epoch ? data.epoch * 1000 : Date.now());
        const list = data.topAllTime?.find((top) => top.type === 'system')?.data ?? [];
        await resolveSystems(list.flatMap((e) => (e.solarSystemID ? [e.solarSystemID] : [])));
      },
      () => {
        if (current()) stats.value = broken();
      },
    );

    // 击杀样本：zKill 一页 + 本站击杀库
    const killData = (async () => {
      const coverage = await killsCoverage();
      const [recent, own] = await Promise.all([
        loadZkillKills(characterID).catch(() => undefined),
        coverage ? loadOwnKills(characterID, coverage) : undefined,
      ]);
      if (!current()) return;
      if (!recent && !own) {
        kills.value = broken();
        similar.value = broken();
        return;
      }
      const since = Date.now() - WINDOW_DAYS * 86_400_000;
      const merged = mergeKills(characterID, since, own?.kills ?? [], recent ?? []);
      kills.value = done({
        kills: merged,
        coverage: own ? coverage : undefined,
        truncated: own?.truncated ?? false,
        zkill: !!recent,
      });
      const relations = associations(merged, characterID);
      if (relations) {
        await resolveNames(
          [relations.allies, relations.targets].flatMap((side) =>
            [...side.characters, ...side.corporations, ...side.alliances].map((e) => e.id),
          ),
        );
      }
      await loadSimilar(characterID, merged, own ? coverage : undefined, current);
    })().catch(() => {
      if (!current()) return;
      if (kills.value.loading) kills.value = broken();
      similar.value = broken();
    });

    await Promise.allSettled([publicData, historyData, statsData, killData]);
  };

  watch(
    id,
    (value) => {
      if (value) void load(value);
      else run++;
    },
    { immediate: true },
  );

  const nameOf = (entity: number) => names.value.get(entity) ?? String(entity);
  const systemName = (system: number) => {
    const row = systems.value.get(system);
    return row ? systemRowName(row, lang.value) : String(system);
  };
  const regionName = (region: number) =>
    pickLocale(regions.value.get(region)?.name, lang.value) || String(region);

  const employment = computed(() =>
    history.value.data ? tenures(history.value.data, Date.now()) : [],
  );

  /** zKill 全时段的常用船和常去星系；星域由它给的前 100 个星系汇总 */
  const tops = computed(() => {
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
    character,
    history,
    stats,
    kills,
    similar,
    notFound,
    employment,
    tops,
    nameOf,
    systemName,
    regionName,
  };
}
