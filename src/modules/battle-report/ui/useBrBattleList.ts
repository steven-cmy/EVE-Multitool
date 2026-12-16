import { computed, ref } from 'vue';
import type { BattleUnit } from '@/modules/battle-report/domain/analysis';
import type { SimilarGroup } from '@/modules/battle-report/domain/similar';
import type { useBrBase } from '@/modules/battle-report/ui/useBrBase';

type Base = ReturnType<typeof useBrBase>;

/** 战斗列表里的手动合并/拆开：勾选、合并相似组、拆开、恢复 */
export function useBrBattleList(deps: {
  battleEdits: Base['battleEdits'];
  selectedId: Base['selectedId'];
  similarGroups: { value: SimilarGroup[] };
  unitList: { value: BattleUnit[] };
}) {
  const { battleEdits, selectedId, similarGroups, unitList } = deps;
  const checked = ref(new Set<number>());
  const isChecked = (id: number) => checked.value.has(id);
  const toggleChecked = (id: number) => {
    const next = new Set(checked.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    checked.value = next;
  };
  /** 战斗 ID → 它所在的相似组 */
  const groupOf = computed(() => {
    const map = new Map<number, SimilarGroup>();
    for (const group of similarGroups.value) for (const id of group.battleIds) map.set(id, group);
    return map;
  });
  /** 每个相似组的第一场（用来在它上面画组标题） */
  const groupHeads = computed(
    () => new Map(similarGroups.value.map((group) => [group.battleIds[0]!, group])),
  );

  /** 相似组从最早开始到最晚结束的跨度，写成 3h 12m 这样的短格式 */
  const groupSpan = (group: SimilarGroup): string => {
    const members = unitList.value.filter((unit) => group.battleIds.includes(unit.id));
    if (!members.length) return '';
    const from = Math.min(...members.map((unit) => Date.parse(unit.startedAt)));
    const to = Math.max(...members.map((unit) => Date.parse(unit.endedAt)));
    const minutes = Math.max(1, Math.round((to - from) / 60_000));
    return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
  };

  const mergeIDs = (ids: number[]) => {
    const unique = [...new Set(ids)];
    if (unique.length < 2) return;
    const mergedSet = new Set(unique);
    battleEdits.value = {
      ...battleEdits.value,
      merges: [
        // 同一批战斗再次合并时，只留最新的一组
        ...battleEdits.value.merges.filter((group) => !group.every((id) => mergedSet.has(id))),
        unique,
      ],
    };
    checked.value = new Set();
  };
  const mergeChecked = () => mergeIDs([...checked.value]);
  const mergeGroup = (group: SimilarGroup) => mergeIDs(group.battleIds);

  /** 把一场战斗拆成它的遭遇 */
  const splitUnit = (unit: BattleUnit) => {
    const edits = battleEdits.value;
    if (edits.splits.includes(unit.id)) return;
    battleEdits.value = { ...edits, splits: [...edits.splits, unit.id] };
  };
  /** 撤销这场战斗上的手动调整：手动合并的拆回原来的几场，拆开的恢复自动合并 */
  const restoreUnit = (unit: BattleUnit) => {
    const edits = battleEdits.value;
    if (unit.merged) {
      battleEdits.value = {
        ...edits,
        merges: edits.merges.filter((ids) => !sameSet(ids, unit.merged!)),
      };
    } else if (unit.splitFrom !== undefined) {
      battleEdits.value = {
        ...edits,
        splits: edits.splits.filter((id) => id !== unit.splitFrom),
      };
      selectedId.value = unit.splitFrom;
    }
  };
  const clearChecked = () => {
    checked.value = new Set();
  };
  return {
    checked,
    isChecked,
    toggleChecked,
    groupOf,
    groupHeads,
    mergeIDs,
    mergeChecked,
    mergeGroup,
    groupSpan,
    splitUnit,
    restoreUnit,
    clearChecked,
  };
}

const sameSet = (a: number[], b: number[]) =>
  a.length === b.length && a.every((id) => b.includes(id));
