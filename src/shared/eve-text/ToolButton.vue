<template>
  <button
    type="button"
    class="tool-button"
    :class="{ on }"
    :title="label"
    :aria-label="label"
    :aria-pressed="on"
    :disabled="disabled"
    @mousedown.prevent
  >
    <slot />
  </button>
</template>

<script setup lang="ts">
/** 工具栏按钮：按下时不抢走编辑区的焦点，手机键盘不会收起 */
defineProps<{ label: string; on?: boolean; disabled?: boolean }>();
</script>

<style scoped>
.tool-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  min-width: 30px;
  height: 30px;
  padding: 0 var(--s3);
  border: 1px solid transparent;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  white-space: nowrap;
  cursor: pointer;
}
.tool-button:hover:not(:disabled) {
  background: var(--button-bg-hover);
}
.tool-button.on {
  border-color: var(--accent-dim);
  background: var(--accent-soft);
}
.tool-button:disabled {
  color: var(--dim);
  cursor: default;
}
</style>
