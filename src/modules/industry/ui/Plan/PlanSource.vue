<script setup lang="ts" generic="T extends string">
/** 一种材料的来源：只列对它适用的几种，点一个就生效 */
defineProps<{ value: T; options: readonly { value: T; label: string }[]; label: string; disabled?: boolean }>();
const emit = defineEmits<{ change: [value: T] }>();
</script>

<template>
  <div class="plan-source" role="group" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :class="{ 'is-active': option.value === value }"
      :disabled="disabled"
      :aria-pressed="option.value === value"
      @click="option.value !== value && emit('change', option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.plan-source {
  display: inline-flex;
  flex: none;
  border: 1px solid var(--line-strong, var(--line));
  border-radius: 4px;
  overflow: hidden;
}
.plan-source button {
  padding: 2px 8px;
  border: 0;
  border-right: 1px solid var(--line);
  background: none;
  color: var(--muted);
  font: inherit;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
}
.plan-source button:last-child {
  border-right: 0;
}
.plan-source button:disabled {
  opacity: 0.5;
  cursor: default;
}
.plan-source button:hover:not(:disabled) {
  color: var(--text);
}
.plan-source button.is-active {
  background: var(--accent-soft);
  color: var(--text);
}
</style>
