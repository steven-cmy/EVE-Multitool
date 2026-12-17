import { computed, watch, ref, onBeforeUnmount } from 'vue';
import {
  buildChildList,
  commonLocation,
  type ChildRow,
} from '@/modules/battle-report/domain/killList';
import {
  type BattleUnit,
  entityIdsOf,
  unitOfEngagement,
} from '@/modules/battle-report/domain/analysis';
import { characterIdsOf } from '@/modules/battle-report/domain/pilots';
import { resolveEntityNames } from '@/core/esi/entityNames';
import { getSystemRow } from '@/core/industry';
import { getType, pickLocale, getGroup } from '@/core/sde';
import { expandBattles, expandOperations } from '@/modules/battle-report/domain/track';
import { battleSource as killSource } from '@/modules/battle-report/domain/frozenSource';
import { loadTopology } from '@/modules/battle-report/domain/topologyLoader';
import { discoverAll } from '@/modules/battle-report/domain/discover';
import { useBrUnits } from '@/modules/battle-report/ui/useBrUnits';
import { useBrCelestials } from '@/modules/battle-report/ui/useBrCelestials';
import type { useBrProgress } from '@/modules/battle-report/ui/useBrProgress';
import { useBrSides } from '@/modules/battle-report/ui/useBrSides';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';

export type BrExpandDeps = Pick<
  ReturnType<typeof useBrUnits>,
  'current' | 'seedUnit' | 'oursParties' | 'unitsOfLevel' | 'unitList'
> &
  Pick<ReturnType<typeof useBrCelestials>, 'loadCelestials' | 'nearName'> &
  Pick<ReturnType<typeof useBrSides>, 'rows'> &
  Pick<
    ReturnType<typeof useBrBase>,
    | 'entityNames'
    | 'systemRows'
    | 'shipNames'
    | 'lang'
    | 'shipGroups'
    | 'shipVolumes'
    | 'result'
    | 'seedEngagementId'
    | 'rangeExpansion'
    | 'expansion'
    | 'expansionSeed'
    | 'selectedId'
    | 'expanding'
    | 'expandError'
    | 'zkbState'
    | 'i18n'
    | 'level'
    | 'ourSideId'
    | 'opExpansion'
    | 'opKey'
    | 'pendingState'
    | 'loading'
  > & { tracker: ReturnType<typeof useBrProgress> };

export function useBrExpand(deps: BrExpandDeps) {
  const {
    current,
    seedUnit,
    oursParties,
    unitsOfLevel,
    unitList,
    loadCelestials,
    nearName,
    rows,
    entityNames,
    systemRows,
    shipNames,
    lang,
    shipGroups,
    shipVolumes,
    result,
    seedEngagementId,
    rangeExpansion,
    expansion,
    expansionSeed,
    selectedId,
    expanding,
    expandError,
    zkbState,
    i18n,
    level,
    ourSideId,
    opExpansion,
    opKey,
    pendingState,
    loading,
    tracker,
  } = deps;
  const childList = computed(() => (current.value ? buildChildList(current.value.unit) : []));
  watch(childList, (list) => void loadCelestials(list), { immediate: true });
  /** 遭遇层：这一处在哪个天体/空间站附近 */
  const currentNear = computed(() => {
    const unit = current.value?.unit;
    return unit?.level === 'engagement' ? nearName(commonLocation(unit.kills)) : undefined;
  });
  watch(
    current,
    (entry) => {
      if (entry?.unit.level !== 'engagement') return;
      void loadCelestials([
        { systems: entry.unit.systems, locationID: commonLocation(entry.unit.kills) },
      ]);
    },
    { immediate: true },
  );
  const AU_KM = 149_597_871;
  const formatDistance = (km: number): string =>
    km >= 1_000_000 ? `${(km / AU_KM).toFixed(1)} AU` : `${km.toLocaleString()} km`;
  const childDuration = (child: ChildRow): string => {
    const minutes = Math.round((Date.parse(child.endedAt) - Date.parse(child.startedAt)) / 60000);
    return minutes > 0 ? ` +${minutes}m` : '';
  };

  const sideOptions = computed(() => rows.value.map((row) => ({ id: row.id, label: row.label })));

  const loadLabels = async (unitKills: BattleUnit['kills'], systems: number[]) => {
    const ids = [...entityIdsOf(unitKills), ...characterIdsOf(unitKills)];
    const [names, rowsList] = await Promise.all([
      resolveEntityNames(ids, (done, total) => tracker.report({ stage: 'labels', done, total })),
      Promise.all(systems.map((id) => getSystemRow(id).catch(() => undefined))),
    ]);
    entityNames.value = new Map([...entityNames.value, ...names]);
    for (const row of rowsList) {
      if (row) systemRows.value.set(row[0], row);
    }
    systemRows.value = new Map(systemRows.value);
  };

  watch(
    current,
    async (entry) => {
      if (!entry) return;
      const typeIDs = new Set<number>();
      for (const stats of entry.analysis.stats.values()) {
        for (const id of stats.ships.keys()) typeIDs.add(id);
      }
      for (const kill of entry.unit.kills) typeIDs.add(kill.victim.shipTypeID);
      const missing = [...typeIDs].filter((id) => !shipNames.value.has(id));
      const types = await Promise.all(missing.map((id) => getType(id).catch(() => undefined)));
      const next = new Map(shipNames.value);
      for (const type of types) {
        if (type) next.set(type.typeID, pickLocale(type.name, lang.value));
      }
      shipNames.value = next;
      const groupIDs = new Map<number, number>();
      const needGroups = [...typeIDs].filter((id) => !shipGroups.value.has(id));
      const groupTypes = await Promise.all(
        needGroups.map((id) => getType(id).catch(() => undefined)),
      );
      const nextVolumes = new Map(shipVolumes.value);
      for (const type of groupTypes) {
        if (!type) continue;
        groupIDs.set(type.typeID, type.groupID);
        nextVolumes.set(type.typeID, type.volume ?? 0);
      }
      shipVolumes.value = nextVolumes;
      const groupRows = new Map(
        await Promise.all(
          [...new Set(groupIDs.values())].map(
            async (id) => [id, await getGroup(id).catch(() => undefined)] as const,
          ),
        ),
      );
      const nextGroups = new Map(shipGroups.value);
      for (const [typeID, groupID] of groupIDs) {
        const row = groupRows.get(groupID);
        if (row) nextGroups.set(typeID, { groupID, name: pickLocale(row.name, lang.value) });
      }
      shipGroups.value = nextGroups;
    },
    { immediate: true },
  );

  const expand = async () => {
    const found = result.value;
    const seedId = seedEngagementId.value;
    const seedEngagement = found?.engagements.find((engagement) => engagement.id === seedId);
    if (!seedEngagement || seedId === undefined) return;
    if (rangeExpansion.value) {
      expansion.value = rangeExpansion.value;
      expansionSeed.value = seedId;
      selectedId.value = rangeExpansion.value.selectedID;
      return;
    }
    if (expansion.value && expansionSeed.value === seedId) {
      selectedId.value = expansion.value.selectedID;
      return;
    }
    expanding.value = true;
    expandError.value = '';
    tracker.begin();
    try {
      const seed = unitOfEngagement(seedEngagement);
      const focusKillIDs = (zkbState.target ?? []).flatMap((t) =>
        t.focusKillID ? [t.focusKillID] : [],
      );
      const extraKillsFound = (found?.engagements ?? [])
        .filter((engagement) => engagement.id !== seedId)
        .flatMap((engagement) => engagement.kills)
        .filter((kill) => focusKillIDs.includes(kill.killmailID));
      const expanded = await expandBattles(
        killSource,
        {
          seed,
          kills: seed.kills,
          marginMs: 30 * 60_000,
          focusKillID: focusKillIDs[0],
          focusKillIDs,
          extraKills: extraKillsFound,
          systemKills: found?.kills.filter(
            (kill) => kill.solarSystemID === seedEngagement.solarSystemID,
          ),
          onProgress: tracker.report,
        },
        loadTopology,
      );
      expansion.value = expanded;
      expansionSeed.value = seedId;
      selectedId.value = expanded.selectedID;
      await loadLabels(expanded.kills, [
        ...new Set(expanded.kills.map((kill) => kill.solarSystemID)),
      ]);
      scheduleZkbRefresh();
    } catch (caught) {
      expandError.value = i18n.t('br.errors.trackFailed', { message: (caught as Error).message });
      level.value = 'engagement';
    } finally {
      expanding.value = false;
      tracker.end();
    }
  };

  const expandOperation = async () => {
    const seed = seedUnit.value;
    if (!seed || !oursParties.value.length) return;
    const key = `${seed.id}:${ourSideId.value}`;
    if (opExpansion.value && opKey.value === key) {
      selectedId.value = opExpansion.value.selectedID;
      return;
    }
    expanding.value = true;
    expandError.value = '';
    tracker.begin();
    try {
      const expanded = await expandOperations(
        killSource,
        {
          seed,
          ours: oursParties.value,
          marginMs: 3 * 3_600_000,
          onProgress: tracker.report,
        },
        loadTopology,
      );
      opExpansion.value = expanded;
      opKey.value = key;
      selectedId.value = expanded.selectedID;
      await loadLabels(expanded.kills, [
        ...new Set(expanded.kills.map((kill) => kill.solarSystemID)),
      ]);
      scheduleZkbRefresh();
    } catch (caught) {
      expandError.value = i18n.t('br.errors.trackFailed', { message: (caught as Error).message });
      level.value = 'engagement';
    } finally {
      expanding.value = false;
      tracker.end();
    }
  };

  watch(level, async (value) => {
    if (value === 'battle') {
      await expand();
      if (
        pendingState.select !== undefined &&
        unitsOfLevel('battle').some((u) => u.id === pendingState.select)
      ) {
        selectedId.value = pendingState.select;
      }
    } else if (value === 'operation') {
      await expandOperation();
    } else {
      selectedId.value = pendingState.select ?? seedEngagementId.value;
    }
    pendingState.select = undefined;
  });
  watch(ourSideId, async () => {
    if (level.value === 'operation') await expandOperation();
  });
  watch(selectedId, (id) => {
    // 只有第一次查询里的遭遇能当战斗层的起点；战斗里新聚出来的遭遇不行
    if (level.value === 'engagement' && result.value?.engagements.some((e) => e.id === id)) {
      seedEngagementId.value = id;
    }
  });

  /**
   * 后端还在向 zKill 补点数、价值、NPC/Solo/Awox 的击杀数：这些数据是后端懒加载的，
   * 补完之前先按已有的数据显示，隔一阵静默地重新读一遍（浏览器不访问 zKill）。
   */
  const zkbPending = ref(0);
  const ZKB_POLL_MS = 20_000;
  const ZKB_MAX_POLLS = 45;
  let zkbTimer: ReturnType<typeof setTimeout> | undefined;

  const stopZkbRefresh = () => {
    if (zkbTimer) clearTimeout(zkbTimer);
    zkbTimer = undefined;
    zkbPending.value = 0;
  };

  const scheduleZkbRefresh = () => {
    if (zkbTimer) clearTimeout(zkbTimer);
    zkbTimer = undefined;
    zkbPending.value = killSource.zkbPending();
    if (zkbPending.value <= 0 || zkbState.polls >= ZKB_MAX_POLLS) return;
    if (!zkbState.target && !zkbState.refresh) return;
    zkbTimer = setTimeout(async () => {
      zkbTimer = undefined;
      zkbState.polls += 1;
      const target = zkbState.target;
      const refresh = zkbState.refresh;
      if ((!target && !refresh) || loading.value || expanding.value) {
        scheduleZkbRefresh();
        return;
      }
      try {
        if (refresh) {
          await refresh();
          if (zkbState.refresh !== refresh) return;
          scheduleZkbRefresh();
          return;
        }
        if (!target) return;
        const found = await discoverAll(killSource, target);
        if (zkbState.target !== target) return;
        const keep = selectedId.value;
        result.value = found;
        if (level.value === 'battle' && expansion.value) {
          expansion.value = null;
          await expand();
        } else if (level.value === 'operation' && opExpansion.value) {
          opExpansion.value = null;
          opKey.value = '';
          await expandOperation();
        }
        const stillThere = unitList.value.some((unit) => unit.id === keep);
        if (keep !== undefined && stillThere) selectedId.value = keep;
      } catch {
        // 静默刷新失败就保留现有数据，下一轮再试
      }
      scheduleZkbRefresh();
    }, ZKB_POLL_MS);
  };

  onBeforeUnmount(() => {
    zkbState.target = undefined;
    zkbState.refresh = undefined;
    stopZkbRefresh();
  });
  return {
    childList,
    currentNear,
    formatDistance,
    childDuration,
    sideOptions,
    loadLabels,
    expand,
    zkbPending,
    stopZkbRefresh,
    scheduleZkbRefresh,
  };
}
