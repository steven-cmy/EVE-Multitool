import { ref, watch } from 'vue';
import { defineStore } from 'pinia';

const KEY = 'market-structures';

interface Stored {
  enabled: boolean;
  manualIds: number[];
}

const read = (): Stored => {
  const fallback: Stored = { enabled: true, manualIds: [] };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Stored>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      manualIds: Array.isArray(parsed.manualIds)
        ? parsed.manualIds.filter((id) => Number.isSafeInteger(id) && id > 0)
        : [],
    };
  } catch {
    return fallback;
  }
};

/** 市场里是否并入自己有权限的玩家建筑，以及手动添加的建筑；记在浏览器里 */
export const useStructureMarketStore = defineStore('StructureMarketStore', () => {
  const initial = read();
  const enabled = ref(initial.enabled);
  const manualIds = ref<number[]>(initial.manualIds);

  watch([enabled, manualIds], () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ enabled: enabled.value, manualIds: manualIds.value }));
    } catch {
      // 忽略配额/隐私模式错误
    }
  }, { deep: true });

  return { enabled, manualIds };
});
