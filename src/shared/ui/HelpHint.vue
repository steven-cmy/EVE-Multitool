<template>
  <button
    ref="anchor"
    type="button"
    class="help-hint"
    :aria-label="label"
    :aria-expanded="open"
    data-test="help"
    @click="toggle"
  >
    ?
  </button>
  <Teleport v-if="open" to="body">
    <div ref="panel" class="help-panel" role="note" data-popup data-test="help-text" :style="style">
      <slot />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef } from 'vue';
import { offscreen, placePopover } from './popoverPlacement';

/** 问号按钮：点开才显示说明，触屏也能用。界面上只留短标签，解释放在这里 */
const { label, width = 300 } = defineProps<{
  /** 读屏的名称 */
  label: string;
  width?: number;
}>();

const anchor = ref<HTMLElement>();
const panel = ref<HTMLElement>();
const open = ref(false);
const style = shallowRef<Record<string, string>>({});

const place = () => {
  if (!anchor.value || !panel.value) return;
  const view = { width: window.innerWidth, height: window.innerHeight };
  const rect = anchor.value.getBoundingClientRect();
  const { left, top, maxHeight } = placePopover(rect, view, {
    width: panel.value.offsetWidth,
    height: panel.value.scrollHeight,
  });
  style.value = {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    maxHeight: `${maxHeight}px`,
  };
};
/** 页面滚动、换大小时跟着按钮走；按钮滚出画面就收起 */
const follow = () => {
  const view = { width: window.innerWidth, height: window.innerHeight };
  if (anchor.value && offscreen(anchor.value.getBoundingClientRect(), view)) close();
  else place();
};
const outside = ({ target }: Event) => {
  if (!anchor.value?.contains(target as Node) && !panel.value?.contains(target as Node)) close();
};
const escape = (event: KeyboardEvent) => {
  if (event.key !== 'Escape') return;
  // 全屏的地图也听这个键
  event.stopPropagation();
  close();
  anchor.value?.focus();
};
const close = () => {
  open.value = false;
  window.removeEventListener('resize', follow);
  window.removeEventListener('scroll', follow, true);
  document.removeEventListener('pointerdown', outside, true);
  document.removeEventListener('keydown', escape, true);
};
const toggle = async () => {
  if (open.value) return close();
  style.value = { left: '0', top: '0', width: `${width}px`, visibility: 'hidden' };
  open.value = true;
  window.addEventListener('resize', follow);
  window.addEventListener('scroll', follow, true);
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', escape, true);
  await nextTick();
  place();
};
onBeforeUnmount(close);
</script>

<style scoped>
.help-hint {
  position: relative;
  flex: none;
  width: 18px;
  height: 18px;
  margin-left: var(--s1);
  padding: 0;
  font: inherit;
  font-size: var(--t-xs);
  font-weight: 400;
  line-height: 1;
  color: inherit;
  vertical-align: 1px;
  background: none;
  border: 1px solid var(--line-strong);
  border-radius: 50%;
  cursor: pointer;
}
.help-hint:hover,
.help-hint[aria-expanded='true'] {
  color: var(--accent);
  border-color: currentcolor;
}
/* 手指点得到 */
.help-hint::after {
  position: absolute;
  inset: -8px;
  content: '';
}
.help-panel {
  position: fixed;
  z-index: 3000;
  box-sizing: border-box;
  max-width: calc(100vw - 16px);
  padding: var(--s2) var(--s3);
  overflow-y: auto;
  font-size: var(--t-md);
  line-height: 1.5;
  color: var(--text);
  overflow-wrap: anywhere;
  background: var(--overlay);
  border: 1px solid var(--line-strong);
}
.help-panel :deep(p) {
  margin: 0 0 var(--s2);
}
.help-panel :deep(p:last-child) {
  margin-bottom: 0;
}
</style>
