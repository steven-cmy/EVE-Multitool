<script setup lang="ts">
/** 在哪里精炼：设施、改装件、植入体、税率。精炼页和生产计划共用同一份设置 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useOfficialText } from '@/shared/names/useOfficialText';
import { refiningTax, useRefiningSettings } from './settings';

const i18n = useI18n();
const officialText = useOfficialText();
const store = useRefiningSettings();
const params = computed(() => store.params);
const npc = computed(() => params.value.facility === 'npc');
const taxPercent = computed({
  get: () => Math.round(refiningTax(params.value) * 10000) / 100,
  set: (value: number | null) => {
    params.value.tax = Math.min(1, Math.max(0, (value ?? 0) / 100));
  },
});

const facilityOptions = computed(() => [
  { value: 'npc', label: i18n.t('reprocess.facilityNpc') },
  { value: 'athanor', label: officialText('reprocess.facilityAthanor') },
  { value: 'tatara', label: officialText('reprocess.facilityTatara') },
  { value: 'upwell', label: i18n.t('reprocess.facilityUpwell') },
]);
const stationEfficiencyOptions = [0.5, 0.4, 0.3].map((value) => ({ value, label: `${Math.round(value * 100)}%` }));
const rigOptions = computed(() => [
  { value: 'none', label: i18n.t('reprocess.rigNone') },
  { value: 't1', label: i18n.t('reprocess.rigT1') },
  { value: 't2', label: i18n.t('reprocess.rigT2') },
]);
const securityOptions = computed(() => [
  { value: 'high', label: i18n.t('reprocess.securityHigh') },
  { value: 'low', label: i18n.t('reprocess.securityLow') },
  { value: 'null', label: i18n.t('reprocess.securityNull') },
]);
const implantOptions = computed(() => [
  { value: 0, label: i18n.t('reprocess.implantNone') },
  { value: 0.01, label: 'RX-801 (+1%)' },
  { value: 0.02, label: 'RX-802 (+2%)' },
  { value: 0.04, label: 'RX-804 (+4%)' },
]);
</script>

<template>
  <div class="refining-form">
    <slot />
    <label class="refining-field">
      <span>{{ i18n.t('reprocess.facility') }}</span>
      <n-select v-model:value="params.facility" :options="facilityOptions" size="small" />
    </label>
    <label v-if="npc" class="refining-field">
      <span>{{ i18n.t('reprocess.stationEfficiency') }}</span>
      <n-select v-model:value="params.stationEfficiency" :options="stationEfficiencyOptions" size="small" />
    </label>
    <template v-else>
      <label class="refining-field">
        <span>{{ i18n.t('reprocess.rig') }}</span>
        <n-select v-model:value="params.rig" :options="rigOptions" size="small" />
      </label>
      <label class="refining-field">
        <span>{{ i18n.t('reprocess.security') }}</span>
        <n-select v-model:value="params.security" :options="securityOptions" size="small" />
      </label>
    </template>
    <label class="refining-field">
      <span>{{ i18n.t('reprocess.implant') }}</span>
      <n-select v-model:value="params.implant" :options="implantOptions" size="small" />
    </label>
    <label v-if="npc" class="refining-field">
      <span>{{ i18n.t('reprocess.standing') }}</span>
      <n-input-number v-model:value="params.standing" :min="-10" :max="10" :precision="2" size="small" />
    </label>
    <label class="refining-field">
      <span>
        {{ i18n.t('reprocess.tax') }}
        <template v-if="npc">({{ i18n.t('reprocess.taxFromStanding') }})</template>
      </span>
      <n-input-number v-model:value="taxPercent" :min="0" :max="100" :precision="2" :disabled="npc" size="small">
        <template #suffix>%</template>
      </n-input-number>
    </label>
  </div>
</template>

<style scoped>
.refining-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--s3) var(--s4);
}
.refining-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
</style>
