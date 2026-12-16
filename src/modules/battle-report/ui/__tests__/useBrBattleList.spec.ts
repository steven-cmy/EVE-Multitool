import { describe, expect, it } from 'vitest';
import { ref } from 'vue';
import type { BattleUnit } from '@/modules/battle-report/domain/analysis';
import type { BattleEdits } from '@/modules/battle-report/domain/battleEdits';
import { emptyEdits } from '@/modules/battle-report/domain/battleEdits';
import { useBrBattleList } from '../useBrBattleList';

const unit = (id: number, extra: Partial<BattleUnit> = {}): BattleUnit => ({
  id,
  level: 'battle',
  systems: [1],
  startedAt: '2026-12-01T18:00:00.000Z',
  endedAt: '2026-12-01T18:05:00.000Z',
  kills: [],
  ...extra,
});

const setup = (groups = [{ id: 1, battleIds: [1, 2, 3] }]) => {
  const battleEdits = ref<BattleEdits>(emptyEdits());
  const selectedId = ref<number | undefined>(1);
  const list = useBrBattleList({
    battleEdits,
    selectedId,
    similarGroups: { value: groups },
    unitList: { value: [] },
  });
  return { battleEdits, selectedId, list };
};

describe('useBrBattleList', () => {
  it('相似组：第一场带组标题，组内每场都标记成组', () => {
    const { list } = setup();
    expect(list.groupHeads.value.get(1)?.battleIds).toEqual([1, 2, 3]);
    expect(list.groupHeads.value.has(2)).toBe(false);
    expect(list.groupOf.value.has(3)).toBe(true);
    expect(list.groupOf.value.has(9)).toBe(false);
  });

  it('全部合并整组；勾选少于两场时不合并', () => {
    const { battleEdits, list } = setup();
    list.toggleChecked(5);
    list.mergeChecked();
    expect(battleEdits.value.merges).toEqual([]);
    list.mergeGroup(list.groupHeads.value.get(1)!);
    expect(battleEdits.value.merges).toEqual([[1, 2, 3]]);
  });

  it('合并所选后清空勾选', () => {
    const { battleEdits, list } = setup();
    list.toggleChecked(4);
    list.toggleChecked(6);
    expect(list.isChecked(4)).toBe(true);
    list.mergeChecked();
    expect(battleEdits.value.merges).toEqual([[4, 6]]);
    expect(list.checked.value.size).toBe(0);
  });

  it('拆成遭遇只记一次；恢复自动合并去掉记录并回到原战斗', () => {
    const { battleEdits, selectedId, list } = setup();
    const battle = unit(1);
    list.splitUnit(battle);
    list.splitUnit(battle);
    expect(battleEdits.value.splits).toEqual([1]);
    selectedId.value = 77;
    list.restoreUnit(unit(77, { splitFrom: 1 }));
    expect(battleEdits.value.splits).toEqual([]);
    expect(selectedId.value).toBe(1);
  });

  it('手动合并的战斗「拆开」：只撤销那一组合并', () => {
    const { battleEdits, list } = setup();
    list.mergeIDs([1, 2]);
    list.mergeIDs([4, 5]);
    list.restoreUnit(unit(1, { merged: [2, 1] }));
    expect(battleEdits.value.merges).toEqual([[4, 5]]);
  });
});
