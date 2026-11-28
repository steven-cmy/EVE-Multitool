<template>
  <div class="calc">
    <n-form ref="formRef" inline :model="formValue" class="calc-form">
      <n-form-item v-for="value in values" :key="value" :path="value">
        <n-input-number
          v-model:value="formValue[value]"
          :min="0"
          :precision="0"
          :show-button="false"
          size="small"
          :input-props="{ 'aria-label': i18n.t(`epoch.calc.${value}`) }"
        >
          <template #suffix>
            {{ i18n.t(`epoch.calc.${value}`) }}
          </template>
        </n-input-number>
      </n-form-item>
    </n-form>
    <n-button-group size="small">
      <n-button
        :aria-label="i18n.t('epoch.calc.subtract')"
        :title="i18n.t('epoch.calc.subtract')"
        @click="emitDelta(true)"
      >
        <template #icon>
          <n-icon><Minus /></n-icon>
        </template>
      </n-button>
      <n-button
        :aria-label="i18n.t('epoch.calc.add')"
        :title="i18n.t('epoch.calc.add')"
        @click="emitDelta()"
      >
        <template #icon>
          <n-icon><Plus /></n-icon>
        </template>
      </n-button>
    </n-button-group>
  </div>
</template>
<script setup lang="ts">
import type { FormInst } from 'naive-ui';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Plus, Minus } from '@vicons/tabler';
import type { TimeDelta } from './time';

const i18n = useI18n();
const emit = defineEmits<{ apply: [delta: TimeDelta] }>();

const formRef = ref<FormInst | null>(null);
const values = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'] as const;

type TimeUnit = (typeof values)[number];
type FormValue = Record<TimeUnit, number>;

const formValue = ref<FormValue>(Object.fromEntries(values.map((key) => [key, 0])) as FormValue);

function emitDelta(minus: boolean = false) {
  const sign = minus ? -1 : 1;
  const delta: TimeDelta = {};

  for (const unit of values) {
    const amount = Number(formValue.value[unit]);
    if (Number.isFinite(amount) && amount !== 0) {
      delta[unit] = amount * sign;
    }
  }

  emit('apply', delta);
}
</script>
<style lang="css" scoped>
.calc {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s3);
  min-width: 0;
}

.calc-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
}

.calc-form :deep(.n-form-item) {
  margin: 0;
  padding: 0;
}

.calc-form :deep(.n-input-number) {
  width: 96px;
}

@media (max-width: 600px) {
  .calc-form :deep(.n-input-number) {
    width: 78px;
  }
}
</style>
