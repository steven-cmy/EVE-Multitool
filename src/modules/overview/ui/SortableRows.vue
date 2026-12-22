<template>
  <ol class="rows">
    <li
      v-for="(item, index) in items"
      :key="String(item)"
      class="row"
      :class="{ over: over === index && dragging !== index, dragging: dragging === index }"
      @dragover.prevent="over = index"
      @drop.prevent="drop(index)"
    >
      <span
        class="grip"
        draggable="true"
        :title="$t('overview.drag')"
        aria-hidden="true"
        @dragstart="start($event, index)"
        @dragend="stop"
        >⠿</span
      >
      <slot :item="item" :index="index" />
      <span class="moves">
        <n-button
          quaternary
          size="tiny"
          :disabled="index === 0"
          :aria-label="$t('overview.moveUp')"
          @click="emit('move', index, index - 1)"
          >▲</n-button
        >
        <n-button
          quaternary
          size="tiny"
          :disabled="index === items.length - 1"
          :aria-label="$t('overview.moveDown')"
          @click="emit('move', index, index + 1)"
          >▼</n-button
        >
      </span>
    </li>
  </ol>
</template>

<script setup lang="ts" generic="T extends string | number | null">
import { ref } from 'vue';

/** 可排序的列表：拖把手，或用上下按钮（键盘和触屏） */
defineProps<{ items: readonly T[] }>();
const emit = defineEmits<{ move: [from: number, to: number] }>();
defineSlots<{ default(props: { item: T; index: number }): unknown }>();

const dragging = ref<number>();
const over = ref<number>();

function start(event: DragEvent, index: number) {
  dragging.value = index;
  // Firefox 要有数据才会开始拖动
  event.dataTransfer?.setData('text/plain', String(index));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
}
function stop() {
  dragging.value = undefined;
  over.value = undefined;
}
function drop(index: number) {
  if (dragging.value !== undefined && dragging.value !== index) emit('move', dragging.value, index);
  stop();
}
</script>

<style scoped>
.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}
.row {
  display: flex;
  align-items: center;
  gap: var(--s4);
  min-height: 34px;
  padding: var(--s1) var(--s2);
  border-bottom: 1px solid var(--line-soft);
}
.row:hover {
  background: var(--row-hover);
}
.row.over {
  box-shadow: inset 0 2px 0 var(--accent);
}
.row.dragging {
  opacity: 0.5;
}
.grip {
  flex: none;
  padding: 0 var(--s2);
  color: var(--dim);
  cursor: grab;
}
.moves {
  flex: none;
  margin-left: auto;
  white-space: nowrap;
}
</style>
