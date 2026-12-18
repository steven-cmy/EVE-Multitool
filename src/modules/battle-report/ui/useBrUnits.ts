import { isEstimated } from '@/modules/battle-report/domain/killValue';
import { computed, ref, watch } from 'vue';
import {
  unitOfEngagement,
  analyzeKills,
  type BattleLevel,
  type BattleUnit,
} from '@/modules/battle-report/domain/analysis';
import { type ChildRow } from '@/modules/battle-report/domain/killList';
import { type PartyKey, clusterSides } from '@/modules/battle-report/domain/sides';
import {
  type LoneEvidence,
  findLoneParties,
  inferLoneParties,
} from '@/modules/battle-report/domain/lone';
import { compareTeams } from '@/modules/battle-report/domain/teams';
import { teamNamesOfKills } from '@/modules/battle-report/ui/useTeamName';
import { analyzeOperation } from '@/modules/battle-report/domain/operation';
import { applyBattleEdits } from '@/modules/battle-report/domain/battleEdits';
import { battleSource as killSource } from '@/modules/battle-report/domain/frozenSource';
import { buildTimeline } from '@/modules/battle-report/domain/timeline';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrNames } from '@/modules/battle-report/ui/useBrNames';

export type BrUnitsDeps = Pick<
  ReturnType<typeof useBrBase>,
  | 'result'
  | 'seedEngagementId'
  | 'i18n'
  | 'ourSideId'
  | 'opExpansion'
  | 'expansion'
  | 'level'
  | 'pendingState'
  | 'selectedId'
  | 'manual'
  | 'battleEdits'
  | 'operationPool'
> &
  Pick<ReturnType<typeof useBrNames>, 'partyName'>;

export function useBrUnits(deps: BrUnitsDeps) {
  const {
    result,
    seedEngagementId,
    i18n,
    ourSideId,
    opExpansion,
    expansion,
    level,
    pendingState,
    selectedId,
    manual,
    battleEdits,
    operationPool,
    partyName,
  } = deps;
  const seedUnit = computed(() => {
    const engagement = result.value?.engagements.find((e) => e.id === seedEngagementId.value);
    return engagement ? unitOfEngagement(engagement) : undefined;
  });
  const seedAnalysis = computed(() =>
    seedUnit.value ? analyzeKills(seedUnit.value.kills) : undefined,
  );
  const seedSides = computed(() => {
    const analysis = seedAnalysis.value;
    if (!analysis) return [];
    const { sides, kills, assignment } = analysis;
    const names = teamNamesOfKills(sides, kills, assignment, partyName, i18n);
    return [...analysis.sides]
      .sort((a, b) =>
        compareTeams({ id: a.id, pilots: a.participants }, { id: b.id, pilots: b.participants }),
      )
      .map((side) => ({ id: side.id, label: names.get(side.id) ?? '' }));
  });
  const oursParties = computed(
    () => seedAnalysis.value?.sides.find((side) => side.id === ourSideId.value)?.parties ?? [],
  );

  /** 战斗列表，加上已经加入、列表里还没有的那些战斗（取到之前不认识，先忽略） */
  const withAdded = (battles: BattleUnit[]): BattleUnit[] => {
    // 战斗列表还没取到（或正在重取）时不单独摆出加入的战斗
    if (!battles.length) return battles;
    const listed = new Set(battles.map((battle) => battle.id));
    const added = battleEdits.value.adds.flatMap((id) => {
      const found = listed.has(id) ? undefined : operationPool.value.get(id);
      return found ? [found] : [];
    });
    return added.length ? [...battles, ...added] : battles;
  };

  /** 某一层的全部单元；遭遇层在有战斗展开结果时，就是这些战斗里的遭遇 */
  const unitsOfLevel = (which: BattleLevel): BattleUnit[] =>
    which === 'operation'
      ? (opExpansion.value?.operations ?? [])
      : which === 'battle'
        ? applyBattleEdits(
            withAdded(expansion.value?.battles ?? opExpansion.value?.battles ?? []),
            battleEdits.value,
          )
        : expansion.value
          ? expansion.value.battles.flatMap((battle) => battle.children ?? [])
          : (result.value?.engagements ?? []).map(unitOfEngagement);
  const unitList = computed<BattleUnit[]>(() => unitsOfLevel(level.value));
  /** 手动调整后选中的战斗不见了：改选合并后的那场，或拆开后的第一段 */
  watch(battleEdits, () => {
    if (level.value !== 'battle' || selectedId.value === undefined) return;
    if (unitList.value.some((unit) => unit.id === selectedId.value)) return;
    const wanted = selectedId.value;
    const next =
      unitList.value.find((unit) => unit.merged?.includes(wanted)) ??
      unitList.value.find((unit) => unit.splitFrom === wanted) ??
      unitList.value[0];
    selectedId.value = next?.id;
  });
  /** 加入的战斗是稍后才取到的：并进战报后 ID 可能变成那一场的，选中跟着走 */
  watch(unitList, (list) => {
    const wanted = selectedId.value;
    if (wanted === undefined || list.some((unit) => unit.id === wanted)) return;
    const merged = list.find((unit) => unit.merged?.includes(wanted));
    if (merged) selectedId.value = merged.id;
  });
  const openChild = (child: ChildRow) => {
    if (!unitsOfLevel(child.level).some((unit) => unit.id === child.id)) return;
    pendingState.select = child.id;
    if (level.value === child.level) {
      selectedId.value = child.id;
      pendingState.select = undefined;
    } else {
      level.value = child.level;
    }
  };
  const units = computed(() =>
    unitList.value.map((unit) => ({
      unit,
      isk: unit.kills.reduce((sum, kill) => sum + (kill.zkb?.totalValue ?? kill.iskValue), 0),
      estimated: unit.kills.some(isEstimated),
    })),
  );
  const unitKey = (unit: BattleUnit) => `${unit.level}:${unit.id}`;
  const currentUnit = computed(() => unitList.value.find((unit) => unit.id === selectedId.value));
  /** 落单方按近期击杀的推断结果，按 层级:单元 保存；空表示查过但证据不足 */
  const loneEvidence = ref(new Map<string, Map<PartyKey, LoneEvidence>>());
  const lookingUpLone = ref(false);
  const current = computed(() => {
    const unit = currentUnit.value;
    if (!unit) return undefined;
    const override = manual.value.get(unitKey(unit));
    let analysis;
    if (unit.level === 'operation' && !override) {
      analysis = analyzeOperation(unit, new Set(oursParties.value));
    } else if (!override && loneEvidence.value.get(unitKey(unit))?.size) {
      const assignment = new Map(clusterSides(unit.kills).assignment);
      for (const [party, evidence] of loneEvidence.value.get(unitKey(unit))!) {
        assignment.set(party, evidence.sideId);
      }
      analysis = analyzeKills(unit.kills, assignment);
    } else {
      analysis = analyzeKills(unit.kills, override);
    }
    return { unit: { ...unit, kills: analysis.kills }, analysis };
  });
  const inferredParties = computed(() => {
    const unit = currentUnit.value;
    return unit && !manual.value.has(unitKey(unit))
      ? (loneEvidence.value.get(unitKey(unit)) ?? new Map<PartyKey, LoneEvidence>())
      : new Map<PartyKey, LoneEvidence>();
  });

  /** 本级别里有看不出站哪边的落单方时，查它自己的近期击杀（每个单元只查一次） */
  watch(
    currentUnit,
    async (unit) => {
      if (!unit || unit.level === 'operation') return;
      const key = unitKey(unit);
      if (loneEvidence.value.has(key) || manual.value.has(key)) return;
      loneEvidence.value.set(key, new Map());
      const clustering = clusterSides(unit.kills);
      if (!findLoneParties(unit.kills, clustering).length) return;
      lookingUpLone.value = true;
      try {
        const middle = (Date.parse(unit.startedAt) + Date.parse(unit.endedAt)) / 2;
        const found = await inferLoneParties(killSource, {
          kills: unit.kills,
          clustering,
          atMs: middle,
        });
        loneEvidence.value = new Map(loneEvidence.value).set(key, found);
      } finally {
        lookingUpLone.value = false;
      }
    },
    { immediate: true },
  );
  const isManual = computed(
    () => !!currentUnit.value && manual.value.has(unitKey(currentUnit.value)),
  );

  const timeline = computed(() => {
    const entry = current.value;
    if (!entry) return { bucketMs: 60_000, startMs: 0, buckets: [] };
    const span = Date.parse(entry.unit.endedAt) - Date.parse(entry.unit.startedAt);
    const bucketMs = Math.max(1, Math.ceil(span / 120 / 60_000)) * 60_000;
    return buildTimeline(entry.unit.kills, entry.analysis.assignment, bucketMs);
  });
  return {
    seedUnit,
    seedSides,
    oursParties,
    unitsOfLevel,
    unitList,
    openChild,
    units,
    unitKey,
    currentUnit,
    lookingUpLone,
    current,
    inferredParties,
    isManual,
    timeline,
  };
}
