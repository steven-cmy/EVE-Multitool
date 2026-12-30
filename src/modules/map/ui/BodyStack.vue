<template>
  <ul class="body-stack" :class="{ mirrored }" :style="place" data-test="body-stack">
    <li v-for="{ body, far } in rows" :key="body.id">
      <button
        type="button"
        :class="{ on: body.id === selected }"
        :aria-pressed="body.id === selected"
        @click="emit('select', body.id)"
        @contextmenu.prevent="emit('menu', body.id, { x: $event.clientX, y: $event.clientY })"
      >
        <img :src="BODY_ICONS[body.kind]" alt="" width="16" height="16" />
        <span class="name">{{ body.name }}</span>
        <span class="num">{{ far }}</span>
      </button>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { distance, formatDistance } from '@/shared/orbit/camera';
import type { SystemBody } from '../domain/systemBodies';
import { BODY_ICONS } from './bodyIcons';
import type { Stack } from './systemMap';

/** 图上叠在一起的实体展开成一列，和游戏里一样；点一行就选中 */
const props = defineProps<{
  stack: Stack;
  /** 距离从它算起 */
  reference?: SystemBody;
  selected?: number;
}>();
const emit = defineEmits<{
  select: [id: number];
  menu: [id: number, page: { x: number; y: number }];
}>();
const { locale } = useI18n();

const rows = computed(() =>
  props.stack.bodies.map((body) => ({
    body,
    far: props.reference
      ? formatDistance(distance(body.position, props.reference.position), locale.value)
      : '',
  })),
);

const ROW = matchMedia('(pointer: coarse)').matches ? 36 : 24;
const MOST = 11;
/** 上下留给顶栏和底部按钮的高度 */
const EDGE = 54;
/** 列表边缘到图标中心的距离 */
const GAP = 11;
/** 靠右时往左展开 */
const mirrored = computed(() => props.stack.x > props.stack.width * 0.6);
const place = computed(() => {
  const { x, y, width, height } = props.stack;
  const above = y - GAP - EDGE;
  const below = height - y - GAP - EDGE;
  const wanted = Math.min(rows.value.length, MOST) * ROW + 4;
  // 和游戏里一样往上展开；上面放不下、下面更宽裕时往下
  const up = above >= wanted || above >= below;
  return {
    ...(up ? { bottom: `${height - y + GAP}px` } : { top: `${y + GAP}px` }),
    ...(mirrored.value ? { right: `${width - x - 15}px` } : { left: `${x - 15}px` }),
    maxHeight: `${Math.min(wanted, up ? above : below)}px`,
    maxWidth: `${(mirrored.value ? x : width - x) + 7}px`,
  };
});
</script>

<style scoped>
.body-stack {
  position: absolute;
  z-index: 1;
  margin: 0;
  padding: 1px 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
  background: #0b0f16;
  border: 1px solid var(--line);
}
button {
  display: flex;
  gap: var(--s2);
  align-items: center;
  width: 100%;
  height: 24px;
  padding: 0 6px;
  font: inherit;
  font-size: var(--t-sm);
  color: #e6ebf3;
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
}
.mirrored button {
  flex-direction: row-reverse;
  text-align: right;
}
button:hover,
button:focus-visible {
  background: rgb(60 70 88 / 0.75);
}
button.on {
  background: var(--accent-soft);
}
img {
  flex: none;
}
.name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.num {
  color: #8d97a8;
  white-space: nowrap;
}
@media (pointer: coarse) {
  button {
    height: 36px;
  }
}
</style>
