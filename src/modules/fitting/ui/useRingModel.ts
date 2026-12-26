import { ref, watch, type Ref } from 'vue';

export const RING_MODEL_KEY = 'fitting-ring-model';

/** 圆环中心要不要显示 3D 舰船，记在本机。触屏设备默认不开，点了才下载 */
export function useRingModel(available: boolean): Ref<boolean> {
  const initial = (): boolean => {
    if (!available) return false;
    try {
      const saved = localStorage.getItem(RING_MODEL_KEY);
      if (saved) return saved === 'on';
    } catch {
      // 存储不可用：用默认值
    }
    return !window.matchMedia('(pointer: coarse)').matches;
  };
  const on = ref(initial());
  watch(on, (value) => {
    try {
      localStorage.setItem(RING_MODEL_KEY, value ? 'on' : 'off');
    } catch {
      // 存储不可用时只在这一页有效
    }
  });
  return on;
}
