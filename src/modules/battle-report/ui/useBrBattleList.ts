import { ref } from 'vue';
import type { BattleUnit } from '@/modules/battle-report/domain/analysis';
import type { useBrBase } from '@/modules/battle-report/ui/useBrBase';

type Base = ReturnType<typeof useBrBase>;

/** 战斗列表里的手动合并/拆开：勾选、加入、拆开、恢复 */
export function useBrBattleList(deps: {
  battleEdits: Base['battleEdits'];
  selectedId: Base['selectedId'];
}) {
  const { battleEdits, selectedId } = deps;
  const checked = ref(new Set<number>());
  const isChecked = (id: number) => checked.value.has(id);
  const toggleChecked = (id: number) => {
    const next = new Set(checked.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    checked.value = next;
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
  /** 把行动列表里的战斗加进当前战报：记下它们，再和战报合并成一场 */
  const addToReport = (report: BattleUnit, ids: number[]) => {
    if (!ids.length) return;
    battleEdits.value = {
      ...battleEdits.value,
      adds: [...new Set([...battleEdits.value.adds, ...ids])],
    };
    mergeIDs([...(report.merged ?? [report.id]), ...ids]);
  };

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
    mergeIDs,
    mergeChecked,
    addToReport,
    splitUnit,
    restoreUnit,
    clearChecked,
  };
}

const sameSet = (a: number[], b: number[]) =>
  a.length === b.length && a.every((id) => b.includes(id));
