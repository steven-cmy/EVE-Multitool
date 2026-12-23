<template>
  <span class="color-field">
    <span class="picker"
      ><n-color-picker
        :value="value"
        :modes="['hex']"
        :show-alpha="false"
        :swatches="SWATCHES"
        size="small"
        :aria-label="label"
        @update:value="(next: string) => emit('update:value', next.slice(0, 7).toLowerCase())"
      >
        <template #label="color">{{ color ? '' : '—' }}</template>
      </n-color-picker></span
    >
    <n-button
      v-if="clearable && value"
      quaternary
      size="tiny"
      @click="emit('update:value', null)"
      >{{ $t('overview.clearColor') }}</n-button
    >
  </span>
</template>

<script setup lang="ts">
/** 任意颜色；值是 #rrggbb，null 表示不着色 */
defineProps<{ value: string | null; label: string; clearable?: boolean }>();
const emit = defineEmits<{ 'update:value': [value: string | null] }>();

const SWATCHES = [
  '#ffffff',
  '#ff4040',
  '#ff9040',
  '#ffd040',
  '#40ff40',
  '#40ffd0',
  '#40a0ff',
  '#b060ff',
];
</script>

<style scoped>
.color-field {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
}
.picker {
  width: 52px;
}
</style>
