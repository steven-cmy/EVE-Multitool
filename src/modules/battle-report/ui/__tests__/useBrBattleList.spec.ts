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

const setup = () => {
  const battleEdits = ref<BattleEdits>(emptyEdits());
  const selectedId = ref<number | undefined>(1);
  const list = useBrBattleList({
    battleEdits,
    selectedId,
  });
  return { battleEdits, selectedId, list };
};

describe('useBrBattleList', () => {
  it('勾选少于两场时不合并', () => {
    const { battleEdits, list } = setup();
    list.toggleChecked(5);
    list.mergeChecked();
    expect(battleEdits.value.merges).toEqual([]);
  });

  it('加入一行：记下加入的战斗，并和战报合并成一组', () => {
    const { battleEdits, list } = setup();
    list.addToReport(unit(1), [9]);
    expect(battleEdits.value.adds).toEqual([9]);
    expect(battleEdits.value.merges).toEqual([[1, 9]]);
  });

  it('接着全部加入：旧的合并组换成包含全部的一组；拆开后加入过的记录还在', () => {
    const { battleEdits, list } = setup();
    list.addToReport(unit(1), [9]);
    list.addToReport(unit(1, { merged: [1, 9] }), [12, 15]);
    expect(battleEdits.value.merges).toEqual([[1, 9, 12, 15]]);
    list.restoreUnit(unit(1, { merged: [1, 9, 12, 15] }));
    expect(battleEdits.value.merges).toEqual([]);
    expect(battleEdits.value.adds).toEqual([9, 12, 15]);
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
