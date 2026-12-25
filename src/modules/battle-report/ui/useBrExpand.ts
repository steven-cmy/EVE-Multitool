import { computed, watch, shallowRef, onBeforeUnmount } from 'vue';
import { patchZkb } from '@/modules/battle-report/domain/zkbPatch';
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
    | 'operationPool'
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
    operationPool,
    pendingState,
    loading,
    tracker,
  } = deps;
  const childList = computed(() => (current.value ? buildChildList(current.value.unit) : []));
  watch(childList, (list) => void loadCelestials(list), { immediate: true });
  /** 遭遇层：这一处在哪个天体/空间站附近 */
  const currentNear = computed(() => {
    const unit = current.value?.unit;
    const id = unit?.level === 'engagement' ? commonLocation(unit.kills) : undefined;
    const name = nearName(id);
    return id && name ? { id, name } : undefined;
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

  /** 已取的船名、船型用的是哪种语言；换了语言全部重取 */
  let namedIn = '';
  watch(
    [current, lang],
    async ([entry, nameLang]) => {
      if (!entry) return;
      const renamed = namedIn !== nameLang;
      namedIn = nameLang;
      const typeIDs = new Set<number>();
      for (const stats of entry.analysis.stats.values()) {
        for (const id of stats.ships.keys()) typeIDs.add(id);
      }
      for (const kill of entry.unit.kills) typeIDs.add(kill.victim.shipTypeID);
      const missing = [...typeIDs].filter((id) => renamed || !shipNames.value.has(id));
      const types = await Promise.all(missing.map((id) => getType(id).catch(() => undefined)));
      const next = new Map(shipNames.value);
      for (const type of types) {
        if (type) next.set(type.typeID, pickLocale(type.name, lang.value));
      }
      shipNames.value = next;
      const groupIDs = new Map<number, number>();
      const needGroups = [...typeIDs].filter((id) => renamed || !shipGroups.value.has(id));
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
   * 后端还在向 zKill 补点数、价值、NPC/Solo/Awox：补完之前先按已有的数据显示，
   * 隔一阵只按 ID 重读还缺的那几封，就地换上（浏览器不访问 zKill）。
   * 补齐或到轮数上限时整场重算一次。
   */
  const zkbBar = shallowRef<{
    done: number;
    total: number;
    stopped: boolean;
    slow?: { done: number; total: number };
  } | null>(null);
  /** 只读本机后端：隔得短一些，进度条跟得上逐封补全。最多 15 分钟 */
  const ZKB_POLL_MS = 3_000;
  const ZKB_MAX_POLLS = 300;
  let zkbSlow: { done: number; total: number } | undefined;
  let zkbTimer: ReturnType<typeof setTimeout> | undefined;
  let zkbEpoch = 0;
  let recomputing = false;

  const stopZkbRefresh = () => {
    if (zkbTimer) clearTimeout(zkbTimer);
    zkbTimer = undefined;
    zkbEpoch += 1;
    zkbSlow = undefined;
    zkbBar.value = null;
  };

  const showZkbBar = () => {
    const stopped = zkbState.polls >= ZKB_MAX_POLLS;
    zkbBar.value = { ...killSource.zkbProgress(), stopped, slow: zkbSlow };
  };

  /** 整场重算：保留当前的选择和手动挪过的各方 */
  const recompute = async () => {
    const { target, refresh } = zkbState;
    recomputing = true;
    try {
      if (refresh) {
        await refresh();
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
    } finally {
      recomputing = false;
    }
  };

  const pollZkb = async () => {
    zkbTimer = undefined;
    if (loading.value || expanding.value) {
      scheduleZkbRefresh();
      return;
    }
    const epoch = zkbEpoch;
    zkbState.polls += 1;
    try {
      const found = await killSource.refillZkb();
      const slow = killSource.zkbPending() > 0 ? await killSource.zkbSlow() : undefined;
      if (epoch !== zkbEpoch) return;
      zkbSlow = slow;
      patchZkb(
        [
          result.value,
          rangeExpansion.value,
          expansion.value,
          opExpansion.value,
          operationPool.value,
        ],
        new Map(found.flatMap((kill) => (kill.zkb ? [[kill.killmailID, kill.zkb] as const] : []))),
      );
      showZkbBar();
      const finished = killSource.zkbPending() <= 0 || zkbState.polls >= ZKB_MAX_POLLS;
      if (finished && !zkbState.recomputed) {
        zkbState.recomputed = true;
        await recompute();
      }
    } catch {
      // 静默刷新失败就保留现有数据，下一轮再试
    }
    if (epoch === zkbEpoch) scheduleZkbRefresh();
  };

  const scheduleZkbRefresh = () => {
    // 重算里会再走到这里，等重算完统一安排
    if (recomputing) return;
    if (zkbTimer) clearTimeout(zkbTimer);
    zkbTimer = undefined;
    if (killSource.zkbPending() <= 0 || (!zkbState.target && !zkbState.refresh)) {
      zkbBar.value = null;
      return;
    }
    showZkbBar();
    if (zkbState.polls >= ZKB_MAX_POLLS) return;
    zkbTimer = setTimeout(() => void pollZkb(), ZKB_POLL_MS);
  };

  /** 到了轮数上限后用户点“刷新”：重新登记还缺的，重新轮询 */
  const retryZkb = async () => {
    const epoch = zkbEpoch;
    zkbState.polls = 0;
    zkbState.recomputed = false;
    showZkbBar();
    await killSource.retryZkb();
    if (epoch === zkbEpoch) scheduleZkbRefresh();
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
    zkbBar,
    retryZkb,
    stopZkbRefresh,
    scheduleZkbRefresh,
  };
}
