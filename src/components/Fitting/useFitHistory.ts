import { computed, ref } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';

/** 撤销/重做 + 模拟历史共用的装配快照栈 */

export interface FitHistoryEntry {
  fit: Fit;
  label: string;
  at: number;
  snapshot?: boolean;
}

const clone = (fit: Fit): Fit => JSON.parse(JSON.stringify(fit)) as Fit;

const MAX_ENTRIES = 100;

export function useFitHistory(initial: Fit) {
  const entries = ref<FitHistoryEntry[]>([
    { fit: clone(initial), label: 'initial', at: Date.now() },
  ]);
  const index = ref(0);

  const canUndo = computed(() => index.value > 0);
  const canRedo = computed(() => index.value < entries.value.length - 1);

  const record = (fit: Fit, label: string) => {
    const next = entries.value.slice(0, index.value + 1);
    next.push({ fit: clone(fit), label, at: Date.now() });
    while (next.length > MAX_ENTRIES) {
      next.shift();
    }
    entries.value = next;
    index.value = next.length - 1;
  };

  const undo = (): Fit | undefined => {
    if (!canUndo.value) {
      return undefined;
    }
    index.value -= 1;
    return clone(entries.value[index.value]!.fit);
  };

  const redo = (): Fit | undefined => {
    if (!canRedo.value) {
      return undefined;
    }
    index.value += 1;
    return clone(entries.value[index.value]!.fit);
  };

  const jump = (target: number): Fit | undefined => {
    if (target < 0 || target >= entries.value.length) {
      return undefined;
    }
    index.value = target;
    return clone(entries.value[target]!.fit);
  };

  const reset = (fit: Fit, label = 'initial') => {
    entries.value = [{ fit: clone(fit), label, at: Date.now() }];
    index.value = 0;
  };

  const recordSnapshot = (fit: Fit, name: string) => {
    const next = entries.value.slice(0, index.value + 1);
    next.push({ fit: clone(fit), label: name, at: Date.now(), snapshot: true });
    while (next.length > MAX_ENTRIES) {
      next.shift();
    }
    entries.value = next;
    index.value = next.length - 1;
  };

  /** 持久化用：只保留最近 limit 条，避免 localStorage 过大 */
  const exportState = (limit = 30): { entries: FitHistoryEntry[]; index: number } => {
    const start = Math.max(0, entries.value.length - limit);
    const sliced = entries.value.slice(start).map((entry) => ({ ...entry, fit: clone(entry.fit) }));
    return { entries: sliced, index: Math.min(index.value - start, sliced.length - 1) };
  };

  /** 恢复持久化历史；数据不合法时保持当前历史 */
  const restoreState = (state: { entries?: FitHistoryEntry[]; index?: number } | undefined): boolean => {
    if (!state || !Array.isArray(state.entries) || state.entries.length === 0) {
      return false;
    }
    const valid = state.entries.filter(
      (entry) => entry && entry.fit && Array.isArray(entry.fit.items) && entry.fit.ship,
    );
    if (valid.length === 0) {
      return false;
    }
    entries.value = valid.slice(-40).map((entry) => ({ ...entry, fit: clone(entry.fit) }));
    const target = typeof state.index === 'number' ? state.index : valid.length - 1;
    index.value = Math.min(Math.max(0, target), entries.value.length - 1);
    return true;
  };

  const historyList = computed(() =>
    entries.value
      .map((entry, at) => ({ ...entry, at: entry.at, index: at }))
      .reverse(),
  );

  return {
    entries,
    index,
    canUndo,
    canRedo,
    record,
    recordSnapshot,
    undo,
    redo,
    jump,
    reset,
    exportState,
    restoreState,
    historyList,
  };
}
