import { ref, type Ref } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { useEscapeFull } from '@/shared/hud/escapeFull';

/**
 * 地图的全屏模式：铺满整个窗口，收起页头和页脚（样式在 theme.css 的 page-fill bleed）。按 Esc 退出，
 * 去别的页面也退出，进出星系不退出。
 * `closeOne` 关掉图上开着的菜单，关了就返回 true，那次 Esc 不退出全屏。
 */
export function useFullView(closeOne: () => boolean): Ref<boolean> {
  const full = ref(false);
  useEscapeFull(full, closeOne);
  onBeforeRouteLeave(() => {
    full.value = false;
  });
  return full;
}
