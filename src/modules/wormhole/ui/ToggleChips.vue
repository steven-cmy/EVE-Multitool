<template>
  <div class="wh-filter" role="group" :aria-label="label">
    <span class="wh-filter-label muted">{{ label }}</span>
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="wh-chip"
      :aria-pressed="selected.includes(option.value)"
      :style="option.color ? { color: option.color } : undefined"
      @click="emit('toggle', option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<script setup lang="ts" generic="T extends string | number">
defineProps<{
  label: string;
  options: { value: T; label: string; color?: string }[];
  selected: readonly T[];
}>();
const emit = defineEmits<{ toggle: [value: T] }>();
</script>

<style scoped>
.wh-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.wh-filter-label {
  min-width: 6.5em;
}
.wh-chip {
  padding: 2px var(--s4);
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
}
.wh-chip:hover {
  background: var(--button-bg-hover);
}
.wh-chip[aria-pressed='true'] {
  background: var(--accent-soft);
  border-color: var(--accent);
}
</style>
