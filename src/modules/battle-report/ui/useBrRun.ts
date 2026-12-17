import {
  parseUtcTime,
  MAX_RANGE_MS,
  discoverRange,
  discoverCampaign,
  type DiscoverResult,
  parseKillInput,
  discoverAll,
} from '@/modules/battle-report/domain/discover';
import { battleSource as killSource } from '@/modules/battle-report/domain/frozenSource';
import { loadFactionWarfare } from '@/modules/battle-report/domain/envLoader';
import { resolveOrganization } from '@/core/esi/organizations';
import { rangeUnits, type BattleLevel } from '@/modules/battle-report/domain/analysis';
import { emptyEdits } from '@/modules/battle-report/domain/battleEdits';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrExpand } from '@/modules/battle-report/ui/useBrExpand';
import type { useBrProgress } from '@/modules/battle-report/ui/useBrProgress';
import { useBrOrgs } from '@/modules/battle-report/ui/useBrOrgs';
import { useBrDetail } from '@/modules/battle-report/ui/useBrDetail';
import type { DiscoverTarget } from '@/modules/battle-report/ui/useBrBase';

export type BrRunDeps = Pick<
  ReturnType<typeof useBrBase>,
  | 'mode'
  | 'zkbState'
  | 'result'
  | 'expansion'
  | 'expansionSeed'
  | 'opExpansion'
  | 'opKey'
  | 'seedEngagementId'
  | 'selectedId'
  | 'expandError'
  | 'error'
  | 'level'
  | 'router'
  | 'fromText'
  | 'toText'
  | 'systemIDs'
  | 'i18n'
  | 'loading'
  | 'partyText'
  | 'opponentText'
  | 'entityNames'
  | 'ourSideId'
  | 'manual'
  | 'battleEdits'
  | 'searchedSystem'
  | 'rangeExpansion'
  | 'rangeNote'
  | 'RANGE_MANY'
  | 'killText'
  | 'extraKills'
> &
  Pick<
    ReturnType<typeof useBrExpand>,
    'stopZkbRefresh' | 'loadLabels' | 'scheduleZkbRefresh' | 'expand'
  > &
  Pick<ReturnType<typeof useBrOrgs>, 'rememberOrg'> &
  Pick<ReturnType<typeof useBrDetail>, 'withListMode'> & {
    tracker: ReturnType<typeof useBrProgress>;
  };

export function useBrRun(deps: BrRunDeps) {
  const {
    mode,
    zkbState,
    result,
    expansion,
    expansionSeed,
    opExpansion,
    opKey,
    seedEngagementId,
    selectedId,
    expandError,
    error,
    level,
    router,
    fromText,
    toText,
    systemIDs,
    i18n,
    loading,
    partyText,
    opponentText,
    entityNames,
    ourSideId,
    manual,
    battleEdits,
    searchedSystem,
    rangeExpansion,
    rangeNote,
    RANGE_MANY,
    killText,
    extraKills,
    stopZkbRefresh,
    loadLabels,
    scheduleZkbRefresh,
    expand,
    rememberOrg,
    withListMode,
    tracker,
  } = deps;
  /** 切换查询方式：丢掉上一个模式的结果，层级回到该模式的默认值 */
  const onModeChange = (value: string) => {
    if (value !== 'kill' && value !== 'system' && value !== 'campaign') return;
    if (mode.value === value) return;
    stopZkbRefresh();
    zkbState.target = undefined;
    zkbState.refresh = undefined;
    zkbState.polls = 0;
    zkbState.recomputed = false;
    killSource.resetZkb();
    mode.value = value;
    result.value = null;
    expansion.value = null;
    expansionSeed.value = undefined;
    opExpansion.value = null;
    opKey.value = '';
    seedEngagementId.value = undefined;
    selectedId.value = undefined;
    expandError.value = '';
    error.value = '';
    level.value = value === 'kill' ? 'battle' : 'engagement';
    router.replace({ query: {} }).catch(() => undefined);
  };

  /** 星系 + 时间区间：直接统计这些星系在区间里的全部击杀 */
  const runRange = async () => {
    const fromMs = parseUtcTime(fromText.value);
    const toMs = parseUtcTime(toText.value);
    if (!systemIDs.value.length) {
      error.value = i18n.t('br.errors.noSystem');
      return;
    }
    if (fromMs === undefined || toMs === undefined) {
      error.value = i18n.t('br.errors.badTime');
      return;
    }
    if (toMs <= fromMs || toMs - fromMs > MAX_RANGE_MS) {
      error.value = i18n.t('br.errors.badRange');
      return;
    }
    loading.value = true;
    const found = await discoverRange(
      killSource,
      systemIDs.value,
      fromMs,
      Math.min(toMs, Date.now()),
      tracker.report,
    );
    const systems = [...systemIDs.value];
    await presentRange(
      found,
      systems,
      {
        systems: systems.join(','),
        from: fromText.value.trim(),
        to: toText.value.trim(),
      },
      () => discoverRange(killSource, systems, fromMs, Math.min(toMs, Date.now())),
    );
  };

  /** 战役：一方视角（可选对手）、一段时间、全宇宙 */
  const runCampaign = async () => {
    const fromMs = parseUtcTime(fromText.value);
    const toMs = parseUtcTime(toText.value);
    if (!partyText.value.trim()) {
      error.value = i18n.t('br.errors.noParty');
      return;
    }
    if (fromMs === undefined || toMs === undefined) {
      error.value = i18n.t('br.errors.badTime');
      return;
    }
    if (toMs <= fromMs || toMs - fromMs > MAX_RANGE_MS) {
      error.value = i18n.t('br.errors.badRange');
      return;
    }
    loading.value = true;
    const party = await resolveOrganization(partyText.value);
    if (!party) {
      error.value = i18n.t('br.errors.partyNotFound', { name: partyText.value.trim() });
      return;
    }
    let opponent: Awaited<ReturnType<typeof resolveOrganization>>;
    if (opponentText.value.trim()) {
      opponent = await resolveOrganization(opponentText.value);
      if (!opponent) {
        error.value = i18n.t('br.errors.partyNotFound', { name: opponentText.value.trim() });
        return;
      }
    }
    rememberOrg(party.name);
    partyText.value = party.name;
    if (opponent) {
      rememberOrg(opponent.name);
      opponentText.value = opponent.name;
    }
    const found = await discoverCampaign(
      killSource,
      party,
      opponent,
      fromMs,
      Math.min(toMs, Date.now()),
      tracker.report,
    );
    const key = (o: { type: string; id: number }) =>
      `${o.type === 'allianceID' ? 'a' : 'c'}:${o.id}`;
    await presentRange(
      found,
      [],
      {
        campaign: key(party),
        ...(opponent ? { vs: key(opponent) } : {}),
        from: fromText.value.trim(),
        to: toText.value.trim(),
      },
      () => discoverCampaign(killSource, party, opponent, fromMs, Math.min(toMs, Date.now())),
    );
    entityNames.value = new Map([
      ...entityNames.value,
      [party.id, party.name],
      ...(opponent ? [[opponent.id, opponent.name] as [number, string]] : []),
    ]);
  };

  /** 区间模式和战役模式共用：结果摆成"区间汇总 + 各处遭遇" */
  const presentRange = async (
    found: DiscoverResult,
    systems: number[],
    query: Record<string, string>,
    refetch: () => Promise<DiscoverResult>,
  ) => {
    const fromMs = found.fromMs;
    const toMs = found.toMs;
    result.value = found;
    expansion.value = null;
    expansionSeed.value = undefined;
    opExpansion.value = null;
    opKey.value = '';
    ourSideId.value = 'side-1';
    expandError.value = '';
    manual.value = new Map();
    battleEdits.value = emptyEdits();
    searchedSystem.value = systems[0] ?? found.kills[0]?.solarSystemID ?? 0;
    seedEngagementId.value = found.selectedID;
    selectedId.value = found.selectedID;
    zkbState.target = undefined;
    if (found.kills.length) {
      const units = rangeUnits(found.engagements, found.kills);
      const unit = units[0]!;
      rangeExpansion.value = {
        kills: found.kills,
        battles: units,
        selectedID: unit.id,
        fromMs,
        toMs,
        tracked: [],
      };
      level.value = 'battle';
      expansion.value = rangeExpansion.value;
      expansionSeed.value = found.selectedID;
      selectedId.value = unit.id;
    } else {
      rangeExpansion.value = null;
      level.value = 'engagement';
    }
    rangeNote.value =
      found.kills.length >= RANGE_MANY
        ? i18n.t('br.status.manyKills', { count: found.kills.length })
        : '';
    await loadLabels(found.kills, [
      ...new Set([...systems, ...found.kills.map((k) => k.solarSystemID)]),
    ]);
    router.replace({ query: withListMode(query) }).catch(() => undefined);
    // 后端补全点数和价值之后静默重新取一遍，保留当前的选择和手动挪过的各方
    const refresh = async () => {
      const next = await refetch();
      if (zkbState.refresh !== refresh) return;
      const keep = selectedId.value;
      result.value = next;
      if (next.kills.length) {
        const units = rangeUnits(next.engagements, next.kills);
        const unit = units[0]!;
        rangeExpansion.value = {
          kills: next.kills,
          battles: units,
          selectedID: unit.id,
          fromMs: next.fromMs,
          toMs: next.toMs,
          tracked: [],
        };
        if (expansion.value) expansion.value = rangeExpansion.value;
        if (
          keep !== undefined &&
          !units.some((u) => u.id === keep) &&
          !next.engagements.some((e) => e.id === keep)
        ) {
          selectedId.value = level.value === 'battle' ? unit.id : next.selectedID;
        }
      }
    };
    zkbState.refresh = refresh;
    scheduleZkbRefresh();
  };

  const run = async () => {
    stopZkbRefresh();
    zkbState.refresh = undefined;
    zkbState.polls = 0;
    zkbState.recomputed = false;
    killSource.resetZkb();
    error.value = '';
    let targets: DiscoverTarget[];
    let query: Record<string, string>;
    tracker.begin();
    try {
      await loadFactionWarfare();
      if (mode.value === 'kill') {
        const killID = parseKillInput(killText.value);
        if (!killID) {
          error.value = i18n.t('br.errors.badKill');
          return;
        }
        loading.value = true;
        const seeds = 1 + extraKills.value.length;
        tracker.report({ stage: 'kill', done: 1, total: seeds });
        const [kill] = await killSource.getKillmails({ entity: { type: 'killID', id: killID } });
        if (!kill) {
          error.value = i18n.t('br.errors.notFound');
          loading.value = false;
          return;
        }
        targets = [
          { systemID: kill.solarSystemID, atMs: Date.parse(kill.time), focusKillID: killID },
        ];
        for (const [index, extraID] of extraKills.value.entries()) {
          tracker.report({ stage: 'kill', done: index + 2, total: seeds });
          const [extra] = await killSource.getKillmails({
            entity: { type: 'killID', id: extraID },
          });
          if (extra) {
            targets.push({
              systemID: extra.solarSystemID,
              atMs: Date.parse(extra.time),
              focusKillID: extraID,
            });
          }
        }
        query = { kill: String(killID) };
        if (extraKills.value.length) query.kills = extraKills.value.join(',');
      } else if (mode.value === 'campaign') {
        await runCampaign();
        return;
      } else {
        await runRange();
        return;
      }
      rangeExpansion.value = null;
      const target = targets[0]!;
      const found = await discoverAll(killSource, targets, { onProgress: tracker.report });
      result.value = found;
      const wanted: BattleLevel = mode.value === 'kill' ? 'battle' : 'engagement';
      const levelChanged = level.value !== wanted;
      level.value = wanted;
      expansion.value = null;
      expansionSeed.value = undefined;
      opExpansion.value = null;
      opKey.value = '';
      ourSideId.value = 'side-1';
      expandError.value = '';
      manual.value = new Map();
      battleEdits.value = emptyEdits();
      searchedSystem.value = target.systemID;
      seedEngagementId.value = found.selectedID;
      selectedId.value = found.selectedID;
      await loadLabels(found.kills, [...new Set(targets.map((t) => t.systemID))]);
      router.replace({ query: withListMode(query) }).catch(() => undefined);
      zkbState.target = targets;
      scheduleZkbRefresh();
      // 层级没变时 watch 不会触发，默认的战斗层要自己展开一次
      if (wanted === 'battle' && !levelChanged) await expand();
    } catch (caught) {
      error.value = i18n.t('br.errors.failed', { message: (caught as Error).message });
    } finally {
      loading.value = false;
      tracker.end();
    }
  };
  return { onModeChange, run };
}
