<template>
  <Teleport v-if="dragHint" to="body">
    <div
      class="bay-drag-hint"
      :class="`is-${dragHint.tone}`"
      role="status"
      :style="position"
    >
      {{ dragHint.text }}
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { dragHint, dragPoint } from './dragState';

const MARGIN = 320;
/** 靠近右边缘和下边缘时换到鼠标的另一侧，避免出屏 */
const position = computed(() => {
  const { x, y } = dragPoint.value;
  const left = x > window.innerWidth - MARGIN;
  const above = y > window.innerHeight - 80;
  return {
    left: `${x + (left ? -24 : 24)}px`,
    top: `${y + (above ? -24 : 24)}px`,
    translate: `${left ? '-100%' : '0'} ${above ? '-100%' : '0'}`,
  };
});
</script>

<style scoped>
.bay-drag-hint {
  position: fixed;
  z-index: 4000;
  max-width: 280px;
  padding: 3px 8px;
  border: 1px solid var(--line-strong);
  background: var(--panel);
  color: var(--text);
  font-size: var(--t-sm);
  pointer-events: none;
}

.bay-drag-hint.is-ok {
  border-color: var(--accent);
}

.bay-drag-hint.is-keep {
  color: var(--muted);
}

.bay-drag-hint.is-remove {
  border-color: var(--danger);
  color: var(--danger);
}
</style>
