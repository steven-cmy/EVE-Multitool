<template>
  <div class="chips" role="group" :aria-label="label">
    <span class="chips-label muted">{{ label }}</span>
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="chip"
      :aria-pressed="selected.includes(option.value)"
      :style="option.color ? { color: option.color } : undefined"
      @click="emit('toggle', option.value)"
    >
      <slot name="icon" :value="option.value" />{{ option.label }}
    </button>
  </div>
</template>

<script setup lang="ts" generic="T extends string | number">
defineProps<{
  label: string;
  options: { value: T; label: string; color?: string }[];
  selected: readonly T[];
}>();
/** 选项文字前面的图标，不传就没有 */
defineSlots<{ icon?: (props: { value: T }) => unknown }>();
const emit = defineEmits<{ toggle: [value: T] }>();
</script>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.chips-label {
  min-width: 6.5em;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  padding: 2px var(--s4);
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
}
.chip:hover {
  background: var(--button-bg-hover);
}
.chip[aria-pressed='true'] {
  background: var(--accent-soft);
  border-color: var(--accent);
}
</style>
