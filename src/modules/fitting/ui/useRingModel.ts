import { computed, ref, watch, type WritableComputedRef } from 'vue';

export const RING_MODEL_KEY = 'fitting-ring-model';

/**
 * 圆环中心要不要显示 3D 舰船，记在本机。默认不开：模型有几 MB 到几十 MB，点了才下载
 * @param available 现在能不能用；不能用时一直是关的，不影响记住的选择
 */
export function useRingModel(available: () => boolean): WritableComputedRef<boolean> {
  const saved = (): boolean => {
    try {
      return localStorage.getItem(RING_MODEL_KEY) === 'on';
    } catch {
      return false;
    }
  };
  const on = ref(saved());
  watch(on, (value) => {
    try {
      localStorage.setItem(RING_MODEL_KEY, value ? 'on' : 'off');
    } catch {
      // 存储不可用时只在这一页有效
    }
  });
  return computed({
    get: () => available() && on.value,
    set: (value) => (on.value = value),
  });
}
