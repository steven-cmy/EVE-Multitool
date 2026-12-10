import { computed, onMounted, ref, type Ref } from 'vue';
import type { SdeBlueprint } from '@/core/sde/types';
import { inventionSourcesOf } from '@/modules/industry/domain/jobs/invention/invention';
import { loadBlueprintMap } from './useBlueprintTable';

/**
 * T2 蓝图自己没有发明活动：它是被某张 T1 蓝图“发明”出来的。
 * 反查蓝图整表，给当前蓝图找能发明它的 T1 蓝图（第一张，按蓝图 id 排序），
 * 工业页和各活动的示意图用它让“发明”按钮在 T2 蓝图上也能点。
 */
export function useInventionSource(blueprintTypeID: Ref<number | undefined>) {
  const map = ref<Map<number, SdeBlueprint>>(new Map());
  onMounted(async () => {
    map.value = await loadBlueprintMap().catch(() => new Map());
  });
  return computed<number | undefined>(() => {
    const id = blueprintTypeID.value;
    if (!id || map.value.size === 0) return undefined;
    return inventionSourcesOf(id, map.value.values()).sort((a, b) => a - b)[0];
  });
}
