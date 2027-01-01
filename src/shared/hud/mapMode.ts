import { computed, ref } from 'vue';
import type { MapMode } from '@/shared/route/types';

const KEY = 'map.view';

/**
 * 现在是 2D 还是 3D：星图、星系内地图和副本地图记的是同一个，没选过时是 2D。
 * `opening`：网址里写明的。给按钮用 `chosen`，用户自己换的才记在本机
 */
export function useMapMode(opening?: MapMode) {
  const mode = ref<MapMode>(opening ?? (localStorage.getItem(KEY) === '3d' ? '3d' : '2d'));
  const chosen = computed({
    get: () => mode.value,
    set: (value: MapMode) => {
      mode.value = value;
      try {
        localStorage.setItem(KEY, value);
      } catch {
        // 存不下时下次从 2D 开始
      }
    },
  });
  return { mode, chosen };
}
