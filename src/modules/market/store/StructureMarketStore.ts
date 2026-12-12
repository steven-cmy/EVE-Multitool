import { ref, watch } from 'vue';
import { defineStore } from 'pinia';

const KEY = 'market-structures';

interface Stored {
  manualIds: number[];
}

const read = (): Stored => {
  const fallback: Stored = { manualIds: [] };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Stored>;
    return {
      manualIds: Array.isArray(parsed.manualIds)
        ? parsed.manualIds.filter((id) => Number.isSafeInteger(id) && id > 0)
        : [],
    };
  } catch {
    return fallback;
  }
};

/** 手动添加的玩家建筑（有权限的建筑自动并入市场，不需要开关）；记在浏览器里 */
export const useStructureMarketStore = defineStore('StructureMarketStore', () => {
  const initial = read();
  const manualIds = ref<number[]>(initial.manualIds);

  watch(manualIds, () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ manualIds: manualIds.value }));
    } catch {
      // 忽略配额/隐私模式错误
    }
  }, { deep: true });

  return { manualIds };
});
