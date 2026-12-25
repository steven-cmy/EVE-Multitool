<template>
  <label class="knob">
    <span class="knob-label">{{ label }}</span>
    <IskInput
      v-if="limit === 'isk'"
      :value="value"
      :min="LIMITS.isk[0]"
      :max="LIMITS.isk[1]"
      :disabled="disabled"
      :label="label"
      class="knob-input is-isk"
      @update:value="onUpdate"
    />
    <n-input-number
      v-else
      :value="value"
      :min="LIMITS[limit][0]"
      :max="LIMITS[limit][1]"
      :step="step"
      :precision="precision"
      :show-button="showButton"
      :disabled="disabled"
      :input-props="{ 'aria-label': label, inputmode: 'decimal' }"
      size="small"
      class="knob-input"
      @update:value="onUpdate"
    />
  </label>
</template>

<script setup lang="ts">
import IskInput from '@/shared/price/IskInput.vue';
import { LIMITS, type LimitKey } from '@/modules/market/domain/chartSettings';

const props = withDefaults(
  defineProps<{
    label: string;
    value: number;
    limit: LimitKey;
    step?: number;
    precision?: number;
    showButton?: boolean;
    disabled?: boolean;
  }>(),
  { step: 1, precision: undefined, showButton: true, disabled: false },
);

const emit = defineEmits<{ 'update:value': [value: number] }>();

const onUpdate = (next: number | null) => {
  if (next === null || !Number.isFinite(next)) {
    return;
  }
  const [min, max] = LIMITS[props.limit];
  emit('update:value', Math.min(max, Math.max(min, next)));
};
</script>

<style scoped>
.knob {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  min-width: 0;
}

.knob-label {
  font-size: var(--t-sm);
  color: var(--muted);
  min-width: 0;
}

.knob-input {
  width: 8.5rem;
  flex: none;
}

.knob-input.is-isk {
  width: 11rem;
}
</style>
