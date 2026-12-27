import type { Ref } from 'vue';
import { useEscapeFull } from '@/shared/hud/escapeFull';
import { fullView } from './mapMemory';

/**
 * 地图的全屏模式：铺满整个窗口，收起页头和页脚（样式在 theme.css 的 page-fill bleed）。按 Esc 退出。
 * 两张地图之间切换不退出，去别的页面才退出（见 mapMemory.ts）。
 * `closeOne` 关掉图上开着的菜单，关了就返回 true，那次 Esc 不退出全屏。
 */
export function useFullView(closeOne: () => boolean): Ref<boolean> {
  useEscapeFull(fullView, closeOne);
  return fullView;
}
