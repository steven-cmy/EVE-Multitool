import { onBeforeUnmount, onMounted, type Ref } from 'vue';
import { fullView } from './mapMemory';

/** 浮在页面上的菜单和弹窗：开着时 Esc 归它们 */
const FLOATING = '.n-base-select-menu, .n-dropdown-menu, .n-modal';

/**
 * 地图的全屏模式：铺满整个窗口，收起页头和页脚（样式在 theme.css 的 page-fill bleed）。按 Esc 退出。
 * 两张地图之间切换不退出，去别的页面才退出（见 mapMemory.ts）。
 * `closeOne` 关掉图上开着的菜单，关了就返回 true，那次 Esc 不退出全屏。
 */
export function useFullView(closeOne: () => boolean): Ref<boolean> {
  const full = fullView;
  // 捕获阶段：菜单自己处理 Esc 之前先看它们开着没有
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (closeOne() || document.querySelector(FLOATING)) return;
    full.value = false;
  };
  onMounted(() => window.addEventListener('keydown', onKey, true));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
  return full;
}
