<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef } from 'vue';
import { useThemeVars } from 'naive-ui';
import type { FitItem } from '@/core/capabilities/kills/types';
import FitContent from './FitContent.vue';
import { offscreen, placePopover } from './popoverPlacement';

/**
 * 装配弹窗：桌面悬停、触屏点按打开；默认插槽是触发元素。
 * 桌面端按视口空间选方向并夹在视口内；窄屏或触屏固定在屏幕中间。
 */
defineProps<{ shipTypeID: number; items: FitItem[]; name?: string }>();

const theme = useThemeVars();
const anchor = ref<HTMLElement>();
const panel = ref<HTMLElement>();
const show = ref(false);
const centered = ref(false);
const position = shallowRef<Record<string, string>>({});

const touch = () => window.matchMedia?.('(hover: none)').matches ?? false;
let timer: number | undefined;
let observer: ResizeObserver | undefined;

const place = () => {
  const element = anchor.value?.firstElementChild;
  const box = panel.value;
  if (!show.value || centered.value || !element || !box) {
    return;
  }
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const rect = element.getBoundingClientRect();
  if (offscreen(rect, viewport)) {
    close();
    return;
  }
  // scrollHeight 是内容的完整高度，不受当前最大高度影响
  const result = placePopover(rect, viewport, {
    width: box.offsetWidth,
    height: box.scrollHeight,
  });
  position.value = {
    left: `${result.left}px`,
    top: `${result.top}px`,
    maxHeight: `${result.maxHeight}px`,
    visibility: 'visible',
  };
};

const outsideClick = (event: MouseEvent) => {
  const target = event.target as Node;
  if (!anchor.value?.contains(target) && !panel.value?.contains(target)) {
    close();
  }
};

const open = async () => {
  window.clearTimeout(timer);
  if (show.value) {
    return;
  }
  centered.value = window.innerWidth < 600 || touch();
  position.value = centered.value ? {} : { left: '0px', top: '0px', visibility: 'hidden' };
  show.value = true;
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  document.addEventListener('click', outsideClick, true);
  await nextTick();
  if (panel.value && typeof ResizeObserver !== 'undefined') {
    // 装配内容是异步加载的，尺寸变了要重新摆放
    observer = new ResizeObserver(place);
    observer.observe(panel.value);
    if (panel.value.firstElementChild) observer.observe(panel.value.firstElementChild);
  }
  place();
};

const close = () => {
  window.clearTimeout(timer);
  show.value = false;
  observer?.disconnect();
  window.removeEventListener('resize', place);
  window.removeEventListener('scroll', place, true);
  document.removeEventListener('click', outsideClick, true);
};

const hoverable = () => !touch() && window.innerWidth >= 600;
const enter = () => {
  if (!hoverable()) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(open, 100);
};
const leave = () => {
  if (!hoverable()) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(close, 150);
};
const press = () => {
  if (hoverable()) return;
  if (show.value) close();
  else void open();
};

onBeforeUnmount(close);
</script>

<template>
  <span ref="anchor" class="fit-anchor" @mouseenter="enter" @mouseleave="leave" @click="press">
    <slot />
  </span>
  <Teleport v-if="show" to="body">
    <div
      ref="panel"
      class="fit-panel"
      :class="{ 'is-centered': centered }"
      :style="[
        {
          background: theme.popoverColor,
          color: theme.textColor2,
          boxShadow: theme.boxShadow2,
          borderRadius: theme.borderRadius,
        },
        position,
      ]"
      @mouseenter="enter"
      @mouseleave="leave"
    >
      <FitContent :ship-type-i-d="shipTypeID" :items="items" :name="name" />
    </div>
  </Teleport>
</template>

<style scoped>
.fit-anchor {
  display: block;
}

.fit-panel {
  position: fixed;
  z-index: 3000;
  box-sizing: border-box;
  width: max-content;
  max-width: min(420px, 100vw - 16px);
  padding: 8px 14px;
  overflow-y: auto;
  font-size: 14px;
}

.fit-panel.is-centered {
  top: 50%;
  left: 50%;
  width: calc(100vw - 16px);
  max-width: none;
  max-height: 80vh;
  transform: translate(-50%, -50%);
}
</style>
