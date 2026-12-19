import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import { loadFittingIndexRows } from '@/core/sde/fittingIndex';
import {
  killsCoverage,
  loadOwnKills,
  loadZkillShipKills,
  WINDOW_DAYS,
} from '../domain/api';
import {
  commonFits,
  recentNamesForAllModes,
  shipKills,
  shipPilots,
  shipSummary,
  type FitSlot,
  type Fits,
  type ShipSummary,
} from '../domain/ships';
import { mergeKills, topCounts, type Count, type EntityKind } from '../domain/stats';
import { broken, done, pending, useLookups, type Block, type KillData } from './useLookups';

const SLOTS: Record<number, FitSlot> = { 1: 'high', 2: 'mid', 3: 'low', 4: 'rig', 5: 'subsystem' };
const DRONE_CATEGORY = 18;

export interface ShipData {
  data: KillData;
  summary: ShipSummary;
  fits?: Fits;
  systems: Count[];
  regions: Count[];
  pilots: Count[];
}

/** 一个实体的一艘船：zKill 的船型页 + 本站库按船型过滤，合并后统计 */
export function useIntelShip(
  target: Ref<{ kind: EntityKind; id: number; type: number } | undefined>,
  lang: Ref<string>,
) {
  const ship = shallowRef<Block<ShipData>>(pending());
  const empty = shallowRef<Block<never>>(pending());
  const {
    resolveNames,
    resolveSampleSystems,
    regionOf,
    securityOf,
    nameOf,
    systemName,
    regionName,
  } = useLookups(lang, empty);

  /** 物品属于哪一组：来自装配索引的槽位和类别；货舱里的同类模块也会被算进去 */
  const slotIndex = async () => {
    const rows = await loadFittingIndexRows();
    const map = new Map<number, FitSlot>();
    for (const row of rows) {
      const slot = row[1] === DRONE_CATEGORY ? 'drone' : SLOTS[row[5] ?? 0];
      if (slot) map.set(row[0], slot);
    }
    return (typeID: number) => map.get(typeID);
  };

  let run = 0;
  onScopeDispose(() => run++);

  const load = async (kind: EntityKind, id: number, type: number) => {
    const mine = ++run;
    ship.value = pending();
    void resolveNames([id]);
    const field = `${kind}ID` as const;
    try {
      const coverage = await killsCoverage();
      const [zkill, own, slotOf] = await Promise.all([
        loadZkillShipKills(kind, id, type).catch(() => undefined),
        coverage ? loadOwnKills(kind, id, coverage, type) : undefined,
        slotIndex(),
      ]);
      if (mine !== run) return;
      if (!zkill && !own) {
        ship.value = broken();
        return;
      }
      const since = Date.now() - WINDOW_DAYS * 86_400_000;
      const kills = shipKills(
        mergeKills(id, since, [own?.kills ?? [], zkill ?? []], field),
        id,
        field,
        type,
      );
      const systems = new Map<number, number>();
      for (const kill of kills) systems.set(kill.solarSystemID, (systems.get(kill.solarSystemID) ?? 0) + 1);
      await resolveSampleSystems(kills);
      if (mine !== run) return;
      const regions = new Map<number, number>();
      for (const [system, count] of systems) {
        const region = regionOf(system);
        if (region) regions.set(region, (regions.get(region) ?? 0) + count);
      }
      const fits = commonFits(kills, id, field, type, slotOf);
      ship.value = done({
        data: {
          kills,
          coverage: own ? coverage : undefined,
          truncated: own?.truncated ?? false,
          zkill: !!zkill,
        },
        summary: shipSummary(kills, id, field, type),
        fits,
        systems: topCounts(systems, 10),
        regions: topCounts(regions, 10),
        pilots: kind === 'character' ? [] : shipPilots(kills, id, field, type),
      });
      const pilots = kind === 'character' ? [] : shipPilots(kills, id, field, type);
      await resolveNames([
        id,
        ...pilots.map((pilot) => pilot.id),
        ...recentNamesForAllModes(kills, id, field),
      ]);
    } catch {
      if (mine === run) ship.value = broken();
    }
  };

  watch(
    target,
    (value) => {
      if (value) void load(value.kind, value.id, value.type);
      else run++;
    },
    { immediate: true },
  );

  const killsBlock = computed<Block<KillData>>(() => ({
    loading: ship.value.loading,
    failed: ship.value.failed,
    data: ship.value.data?.data,
    at: ship.value.at,
  }));

  return { ship, killsBlock, nameOf, systemName, regionName, securityOf, resolveNames };
}
