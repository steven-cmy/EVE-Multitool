import { computed, ref } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';

/** 撤销/重做 + 模拟历史共用的装配快照栈 */

export interface FitHistoryEntry {
  fit: Fit;
  label: string;
  at: number;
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

  const historyList = computed(() =>
    entries.value
      .map((entry, at) => ({ ...entry, at: entry.at, index: at }))
      .reverse(),
  );

  return { entries, index, canUndo, canRedo, record, undo, redo, jump, reset, historyList };
}
