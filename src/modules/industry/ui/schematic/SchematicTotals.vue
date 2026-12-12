<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';

defineProps<{
  dx: number;
  outputLabel?: string;
  durationText: string;
  payerLabel?: string;
  cost: number | undefined;
}>();
const emit = defineEmits<{ 'open-facilities': [] }>();
const i18n = useI18n();
</script>

<template>
  <div class="isc-loc" :style="{ left: `${803 + dx}px`, top: '384px', width: '380px' }">
    <div class="isc-label">{{ i18n.t('industry.outputLocation') }}</div>
    <button type="button" class="isc-select" :title="i18n.t('industry.openFacilities')" @click="emit('open-facilities')">
      <i class="isc-cube" />{{ outputLabel || i18n.t('industry.itemHangar') }}<em>▾</em>
    </button>
  </div>
  <div class="isc-label isc-total-label" :style="{ left: `${800 + dx}px`, top: '452px' }">{{ i18n.t('industry.jobDuration') }}</div>
  <div class="isc-total num" :style="{ left: `${800 + dx}px`, top: '466px' }">{{ durationText }}</div>
  <div class="isc-label isc-total-label" :style="{ left: `${973 + dx}px`, top: '452px' }">{{ i18n.t('industry.totalJobCost') }}</div>
  <button
    type="button"
    class="isc-payer"
    :title="(payerLabel ? payerLabel + ' · ' : '') + i18n.t('industry.openFacilities')"
    :style="{ left: `${973 + dx}px`, top: '468px' }"
    @click="emit('open-facilities')"
  ><svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="5" r="3.2" /><path d="M2 15 Q2 9 8 9 Q14 9 14 15 Z" /></svg><em>▾</em></button>
  <div class="isc-total num isc-cost" :style="{ left: `${1032 + dx}px`, top: '466px' }"><PriceText inline :value="cost" /></div>
</template>

<style scoped>
.isc-loc,
.isc-total,
.isc-total-label,
.isc-payer {
  position: absolute;
  z-index: 2;
}

.isc-label {
  display: flex;
  justify-content: space-between;
  color: #8f8e92;
  font-size: var(--t-md);
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.isc-loc {
  background: #0f0d13;
}

.isc-loc .isc-label {
  padding: 2px 6px 0 0;
}

.isc-select {
  border: 0;
  font: inherit;
  text-align: left;
  width: 100%;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 26px;
  margin-top: 2px;
  padding: 0 8px;
  font-size: var(--t-lg);
  color: #e1e0e4;
  background: #0a090c;
}

.isc-select em {
  margin-left: auto;
  font-style: normal;
  font-size: var(--t-sm);
  color: #bdbcc0;
}

.isc-cube {
  width: 12px;
  height: 12px;
  border: 1px dashed #d7d6da;
  background: #6a696c;
}

.isc-total-label {
  white-space: nowrap;
}

.isc-total {
  font-size: var(--t-xl);
  color: #efeff1;
  white-space: nowrap;
}

.isc-payer {
  border: 0;
  font: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 60px;
  height: 26px;
  padding: 0 8px;
  background: #0b0a0d;
  clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%);
}

.isc-payer svg {
  fill: #efeff1;
}

.isc-payer em {
  font-style: normal;
  font-size: var(--t-sm);
  color: #bdbcc0;
}
</style>
