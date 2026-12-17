import { computed, ref, watch, type Ref } from 'vue';
import type { BattleUnit } from '@/modules/battle-report/domain/analysis';
import { mergeBattles } from '@/modules/battle-report/domain/battle';
import { clusterEngagements, isNpcOnly } from '@/modules/battle-report/domain/engagement';
import { ensureKillValues } from '@/modules/battle-report/domain/killValue';
import { battleSource as killSource } from '@/modules/battle-report/domain/frozenSource';
import { normalizeKills } from '@/modules/battle-report/domain/normalize';
import {
  findOperationList,
  type OperationCandidate,
} from '@/modules/battle-report/domain/operationList';
import type { PartyKey } from '@/modules/battle-report/domain/sides';
import { loadTopology } from '@/modules/battle-report/domain/topologyLoader';
import { topParties, trackParties } from '@/modules/battle-report/domain/track';

const WINDOW_MS = 6 * 3_600_000;

export interface OperationList {
  /** 当前战报 */
  report: BattleUnit | undefined;
  loading: boolean;
  error: string;
  rows: OperationCandidate[];
}

/** 战报页的「可能是同一趟行动」：取战报各方前后 6 小时的击杀，组成战斗后挑出又出现的那些 */
export function useBrOperationList(deps: {
  /** 能用列表时返回当前战报和阵营归属 */
  target: () => { report: BattleUnit; assignment: ReadonlyMap<PartyKey, string> } | undefined;
  /** 当前的战斗列表 */
  unitList: () => BattleUnit[];
  /** 查到过的战斗，按 ID；加入战报时从这里取 */
  pool: Ref<Map<number, BattleUnit>>;
  /** 换了一次查询（或数据源）时变化 */
  generation: () => unknown;
  /** 取到新战斗后补名字 */
  loadLabels: (kills: BattleUnit['kills'], systems: number[]) => Promise<void>;
}) {
  const loading = ref(false);
  const error = ref('');
  const rows = ref<OperationCandidate[]>([]);
  const cache = new Map<string, OperationCandidate[]>();
  const { pool } = deps;
  watch(deps.generation, () => cache.clear());

  /** 列表出来以后再补估值：只改这些新查到的战斗里的击杀，取不到价格就保持原值 */
  const fillValues = async (raw: Parameters<typeof normalizeKills>[0], battles: BattleUnit[]) => {
    await ensureKillValues(raw);
    const values = new Map(normalizeKills(raw).map((kill) => [kill.killmailID, kill]));
    for (const battle of battles) {
      for (const unit of [battle, ...(battle.children ?? [])]) {
        for (const kill of unit.kills) {
          const next = values.get(kill.killmailID);
          if (!next) continue;
          kill.iskValue = next.iskValue;
          kill.valueSource = next.valueSource;
        }
      }
    }
    pool.value = new Map(pool.value);
  };

  const target = computed(() => deps.target());
  const key = computed(() => {
    const now = target.value;
    if (!now) return '';
    const sides = [...now.assignment].map(([party, side]) => `${party}=${side}`).sort();
    return `${now.report.id}|${now.report.kills.length}|${sides.join(',')}`;
  });

  watch(
    key,
    async (wanted) => {
      error.value = '';
      rows.value = cache.get(wanted) ?? [];
      loading.value = false;
      const now = target.value;
      if (!wanted || !now || cache.has(wanted)) return;
      const { report, assignment } = now;
      loading.value = true;
      try {
        const sides = new Set(assignment.values()).size;
        const parties = topParties(report.kills, assignment, sides, 5);
        const from = Date.parse(report.startedAt) - WINDOW_MS;
        const to = Math.min(Date.parse(report.endedAt) + WINDOW_MS, Date.now());
        const raw = await trackParties(killSource, parties, from, to, { values: false });
        const fetched = normalizeKills(raw);
        const listed = deps.unitList();
        const used = new Set(
          [report, ...listed].flatMap((unit) => unit.kills.map((kill) => kill.killmailID)),
        );
        const kills = fetched.filter((kill) => !used.has(kill.killmailID));
        const topology = await loadTopology([...new Set(kills.map((kill) => kill.solarSystemID))]);
        const { engagements, isolated } = clusterEngagements(kills, { minKills: 1 });
        const merged = mergeBattles(engagements, topology, {}, isolated);
        const battles = [
          ...listed.filter((unit) => unit.id !== report.id && !isNpcOnly(unit.kills)),
          ...merged,
        ];
        const found = findOperationList(report, assignment, battles);
        const listedKills = found.flatMap((row) => row.battle.kills);
        await deps.loadLabels(listedKills, [
          ...new Set(listedKills.map((kill) => kill.solarSystemID)),
        ]);
        cache.set(wanted, found);
        // 池里留全部战斗：打开快照时加入过的那些不一定都还在表里
        const next = new Map(pool.value);
        for (const battle of battles) next.set(battle.id, battle);
        pool.value = next;
        if (key.value === wanted) rows.value = found;
        void fillValues(raw, merged).catch(() => undefined);
      } catch (caught) {
        if (key.value === wanted) error.value = (caught as Error).message;
      } finally {
        if (key.value === wanted) loading.value = false;
      }
    },
    { immediate: true },
  );

  const list = computed<OperationList>(() => ({
    report: target.value?.report,
    loading: loading.value,
    error: error.value,
    rows: rows.value,
  }));

  return { operationList: list };
}
