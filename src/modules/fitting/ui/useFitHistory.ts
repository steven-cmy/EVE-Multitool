import { computed, ref } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';
import { fitChanges, type FitChange } from '@/modules/fitting/domain/fitChanges';
import { fitsEqual } from '@/modules/fitting/domain/model';
import { scenarioOf, withScenario } from '@/modules/fitting/domain/scenario';

/** 撤销/重做 + 模拟历史共用的装配状态，从早到晚排列 */

export interface FitHistoryEntry {
  fit: Fit;
  /** 动作名；旧版本保存的快照这里是快照的名字 */
  label: string;
  at: number;
  /** 快照：不会因为历史变多或撤销后重新修改而丢掉 */
  snapshot?: boolean;
  /** 快照的名字 */
  name?: string;
  /** 这一步和前一步相比改了什么；旧版本保存的没有 */
  changes?: FitChange[];
  /** 撤销后又改了别的，这个快照不在现在这条线上：撤销、重做跳过它，仍可以直接点开 */
  detached?: boolean;
}

/** DPS 模拟的设置不算历史 */
const withoutGraph = (fit: Fit): Fit => withScenario(fit, { ...scenarioOf(fit), graph: undefined });

const clone = (fit: Fit): Fit => JSON.parse(JSON.stringify(fit)) as Fit;

/** 普通状态最多留多少条；快照不算在内 */
const MAX_ENTRIES = 100;
const MAX_RESTORED = 40;

/** 去掉最早的普通状态；快照和正停在的那一条留着 */
const trim = (list: FitHistoryEntry[], index: number, limit: number) => {
  let extra = list.filter((entry) => !entry.snapshot).length - limit;
  const current = list[index];
  const entries = list.filter((entry) => {
    if (extra <= 0 || entry.snapshot || entry === current) {
      return true;
    }
    extra -= 1;
    return false;
  });
  return { entries, index: current ? entries.indexOf(current) : entries.length - 1 };
};

export function useFitHistory(initial: Fit) {
  const entries = ref<FitHistoryEntry[]>([
    { fit: clone(initial), label: 'initial', at: Date.now() },
  ]);
  const index = ref(0);

  const undoIndex = computed(() =>
    entries.value
      .slice(0, index.value)
      .map((entry) => !entry.detached)
      .lastIndexOf(true),
  );
  const redoIndex = computed(() =>
    entries.value.findIndex((entry, at) => at > index.value && !entry.detached),
  );
  const canUndo = computed(() => undoIndex.value >= 0);
  const canRedo = computed(() => redoIndex.value >= 0);

  const set = (next: { entries: FitHistoryEntry[]; index: number }) => {
    entries.value = next.entries;
    index.value = next.index;
  };

  const record = (fit: Fit, label: string) => {
    const past = entries.value.slice(0, index.value + 1);
    const base = past.pop()!;
    const kept = entries.value
      .slice(index.value + 1)
      .filter((entry) => entry.snapshot)
      .map((entry) => ({ ...entry, detached: true }));
    const next: FitHistoryEntry[] = [
      ...past,
      { ...base, detached: undefined },
      ...kept,
      { fit: clone(fit), label, at: Date.now(), changes: fitChanges(base.fit, fit) },
    ];
    set(trim(next, next.length - 1, MAX_ENTRIES));
  };

  const jump = (target: number): Fit | undefined => {
    const entry = entries.value[target];
    if (!entry) {
      return undefined;
    }
    index.value = target;
    return clone(entry.fit);
  };

  const undo = (): Fit | undefined => jump(undoIndex.value);
  const redo = (): Fit | undefined => jump(redoIndex.value);

  const reset = (fit: Fit, label = 'initial') =>
    set({ entries: [{ fit: clone(fit), label, at: Date.now() }], index: 0 });

  const patch = (target: number, change: Partial<FitHistoryEntry>) => {
    entries.value = entries.value.map((entry, at) =>
      at === target ? { ...entry, ...change } : entry,
    );
  };

  /** 把现在的状态标成快照；历史里还没有现在这个样子时先记一条 */
  const recordSnapshot = (fit: Fit, name: string) => {
    if (!fitsEqual(withoutGraph(entries.value[index.value]!.fit), withoutGraph(fit))) {
      record(fit, 'edit');
    }
    patch(index.value, { snapshot: true, name });
  };

  /** 删除快照：变回普通状态，留在历史里 */
  const removeSnapshot = (target: number) => {
    patch(target, { snapshot: undefined, name: undefined });
    set(trim(entries.value, index.value, MAX_ENTRIES));
  };

  /** 持久化用：普通状态只保留最近 limit 条，避免 localStorage 过大 */
  const exportState = (limit = 30): { entries: FitHistoryEntry[]; index: number } => {
    const kept = trim(entries.value, index.value, limit);
    return {
      entries: kept.entries.map((entry) => ({ ...entry, fit: clone(entry.fit) })),
      index: kept.index,
    };
  };

  /** 恢复持久化历史；数据不合法时保持当前历史 */
  const restoreState = (
    state: { entries?: FitHistoryEntry[]; index?: number } | undefined,
  ): boolean => {
    if (!state || !Array.isArray(state.entries) || state.entries.length === 0) {
      return false;
    }
    const valid = state.entries.filter(
      (entry) => entry && entry.fit && Array.isArray(entry.fit.items) && entry.fit.ship,
    );
    if (valid.length === 0) {
      return false;
    }
    const target = typeof state.index === 'number' ? state.index : valid.length - 1;
    set(
      trim(
        valid.map((entry) => ({ ...entry, fit: clone(entry.fit) })),
        Math.min(Math.max(0, target), valid.length - 1),
        MAX_RESTORED,
      ),
    );
    return true;
  };

  /** 从新到旧，给历史窗口用 */
  const historyList = computed(() =>
    entries.value.map((entry, at) => ({ ...entry, index: at })).reverse(),
  );

  return {
    entries,
    index,
    canUndo,
    canRedo,
    record,
    recordSnapshot,
    removeSnapshot,
    undo,
    redo,
    jump,
    reset,
    exportState,
    restoreState,
    historyList,
  };
}
