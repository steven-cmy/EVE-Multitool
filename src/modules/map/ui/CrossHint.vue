<template>
  <div class="cross-hint" role="status">
    <Transition name="cross-hint">
      <button v-if="text" type="button" data-test="cross-hint" @click="$emit('go')">
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <circle cx="10" cy="10" r="8" />
          <circle
            class="full"
            cx="10"
            cy="10"
            r="8"
            pathLength="1"
            :stroke-dasharray="`${share} 1`"
          />
        </svg>
        {{ text }}
      </button>
    </Transition>
  </div>
</template>

<script setup lang="ts">
/** 缩放到头后写在画面中间偏下：继续同一个方向会去哪里，点它直接去 */
defineProps<{
  text?: string;
  /** 还要继续多少，0 到 1 */
  share: number;
}>();
defineEmits<{ go: [] }>();
</script>

<style scoped>
.cross-hint {
  position: absolute;
  top: 64%;
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
  padding: 0 var(--s2);
  pointer-events: none;
}
button {
  display: flex;
  gap: var(--s2);
  align-items: center;
  padding: var(--s2) var(--s3);
  font: inherit;
  font-size: var(--t-sm);
  color: #fff;
  background: rgb(11 15 22 / 0.9);
  border: 1px solid var(--line);
  border-radius: 999px;
  cursor: pointer;
  pointer-events: auto;
}
button:hover {
  border-color: var(--accent);
}
svg {
  flex: none;
  transform: rotate(-90deg);
}
circle {
  fill: none;
  stroke: var(--line);
  stroke-width: 3;
}
.full {
  stroke: var(--accent);
}
.cross-hint-leave-active {
  transition: opacity 0.3s;
}
.cross-hint-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .cross-hint-leave-active {
    transition: none;
  }
}
</style>
