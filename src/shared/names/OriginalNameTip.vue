<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useThemeVars } from 'naive-ui';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { nameAtPoint, type HoveredName } from './nameAtPoint';
import { placeTip } from './tipPlacement';

/**
 * “重要名称”设为英文时，指着页面上任何一个英文官方名称就显示它的原文。全站只在 App 里放一个。
 *
 * 不绑在各个名称上，而是看指针下面的文字，所以按钮、下拉选项、别的弹窗里的名称都有，
 * 也不影响这些元素原来的弹窗：两个同时出现，这一个会避开已有的。
 */
const DELAY_MS = 150;
/** 显示期间多久对一次位置：别的弹窗可能晚一点才出现，页面也可能滚动 */
const FOLLOW_MS = 100;
const OTHER_POPUPS = '.v-binder-follower-content, .fit-panel, [data-popup]';

const language = useLanguageStore();
const theme = useThemeVars();
const lang = computed(() => language.getShortLocale() ?? 'en');
const active = computed(() => lang.value !== 'en' && language.getNameLang() === 'en');

const names = shallowRef<string[]>([]);
const tip = ref<HTMLElement>();
const position = shallowRef<Record<string, string>>({});
let pointer = { x: 0, y: 0 };
let timer: number | undefined;
let follower: number | undefined;

const lookup = (): HoveredName | undefined => {
  const target = document.elementFromPoint(pointer.x, pointer.y);
  return target ? nameAtPoint(target, pointer.x, pointer.y, lang.value) : undefined;
};

const hide = () => {
  window.clearTimeout(timer);
  window.clearInterval(follower);
  timer = follower = undefined;
  if (names.value.length) names.value = [];
};

const place = async () => {
  const found = lookup();
  if (!found) {
    hide();
    return;
  }
  if (found.originals.join('\n') !== names.value.join('\n')) {
    names.value = found.originals;
    position.value = { left: '0px', top: '0px', visibility: 'hidden' };
    await nextTick();
  }
  if (!tip.value) return;
  const occupied = [...document.querySelectorAll(OTHER_POPUPS)]
    .map((popup) => popup.getBoundingClientRect())
    // 名称自己就在这个弹窗里时，没法也不必避开它
    .filter((box) => !(pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom));
  const { left, top } = placeTip(
    found.box,
    { width: tip.value.offsetWidth, height: tip.value.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
    occupied,
  );
  position.value = { left: `${left}px`, top: `${top}px`, visibility: 'visible' };
};

const show = () => {
  void place();
  window.clearInterval(follower);
  follower = window.setInterval(place, FOLLOW_MS);
};

const onMove = (event: PointerEvent) => {
  pointer = { x: event.clientX, y: event.clientY };
  if (event.buttons) {
    hide(); // 正在拖动
    return;
  }
  // 已经在显示的由定时核对位置，移到别的文字上会自己换掉或收起
  if (follower !== undefined) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => lookup() && show(), DELAY_MS);
};
/** 触屏没有悬停，点一下名称时显示 */
const onUp = (event: PointerEvent) => {
  if (event.pointerType === 'mouse') return;
  hide();
  pointer = { x: event.clientX, y: event.clientY };
  if (lookup()) show();
};
const onOut = (event: PointerEvent) => {
  if (event.pointerType === 'mouse' && !event.relatedTarget) hide();
};

const listen = (on: boolean) => {
  const method = on ? 'addEventListener' : 'removeEventListener';
  document[method]('pointermove', onMove as EventListener);
  document[method]('pointerup', onUp as EventListener);
  document[method]('pointerout', onOut as EventListener);
};
watch(
  active,
  (on, was) => {
    if (on) listen(true);
    else if (was) {
      listen(false);
      hide();
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  listen(false);
  hide();
});
</script>

<template>
  <Teleport v-if="names.length" to="body">
    <div
      ref="tip"
      class="original-name"
      role="tooltip"
      :style="[
        {
          background: theme.popoverColor,
          color: theme.textColor2,
          boxShadow: theme.boxShadow2,
          borderRadius: theme.borderRadius,
        },
        position,
      ]"
    >
      <div v-for="name in names" :key="name">{{ name }}</div>
    </div>
  </Teleport>
</template>

<style scoped>
.original-name {
  position: fixed;
  z-index: 100000;
  box-sizing: border-box;
  width: max-content;
  max-width: min(360px, 100vw - 8px);
  padding: 4px 10px;
  border: 1px solid var(--line-strong);
  font-size: var(--t-md);
  line-height: 1.4;
  pointer-events: none;
}
</style>
