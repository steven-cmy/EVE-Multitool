<script setup lang="ts">
/** 材料多久买一次：一开始全部买齐，或赶在用到之前分批买 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const days = defineModel<number>({ required: true });
const i18n = useI18n();
const CHOICES = [0, 1, 3, 7];
const options = computed(() =>
  [...new Set([...CHOICES, days.value])].sort((a, b) => a - b).map((value) => ({ value, label: value === 0 ? i18n.t('plan.stage.once') : i18n.t('plan.stage.every', { n: value }) })),
);
</script>

<template>
  <label class="bp-field" :title="i18n.t('plan.stage.tip')">
    <span>{{ i18n.t('plan.stage.label') }}</span>
    <n-select v-model:value="days" :options="options" size="small" style="width: 190px" />
  </label>
</template>
