<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import TypeRender from '@/shared/type/TypeRender.vue';

defineProps<{
  dx: number;
  facilityName: string;
  facilityTypeID: number;
  inputLabel?: string;
}>();
const emit = defineEmits<{ 'open-facilities': [] }>();
const i18n = useI18n();
</script>

<template>
  <div
    class="isc-box isc-facility is-action"
    role="button"
    tabindex="0"
    :title="i18n.t('industry.openFacilities')"
    :style="{ left: `${803 + dx}px`, top: '7px', width: '380px', height: '55px' }"
    @click="emit('open-facilities')"
    @keydown.enter="emit('open-facilities')"
  >
    <div>
      <div class="isc-label">{{ i18n.t('industry.facility') }}</div>
      <div class="isc-facility-name">{{ facilityName }}</div>
    </div>
    <TypeRender :typeid="facilityTypeID" :size="128" class="isc-facility-img" />
  </div>
  <div class="isc-loc" :style="{ left: `${803 + dx}px`, top: '66px', width: '380px' }">
    <div class="isc-label">{{ i18n.t('industry.inputLocation') }}</div>
    <button type="button" class="isc-select" :title="i18n.t('industry.openFacilities')" @click="emit('open-facilities')">
      <i class="isc-cube" />{{ inputLabel || i18n.t('industry.itemHangar') }}<em>▾</em>
    </button>
  </div>
</template>

<style scoped>
.isc-box,
.isc-loc {
  position: absolute;
  z-index: 2;
}

.isc-box {
  display: flex;
  justify-content: space-between;
  align-items: stretch;
  padding: 4px 0 0 10px;
  background: #0f0d13;
  background-image: linear-gradient(#ff9900, #ff9900), linear-gradient(#ff9900, #ff9900);
  background-size: 6px 1px, 6px 1px;
  background-position: left top, right bottom;
  background-repeat: no-repeat;
}

.isc-label {
  display: flex;
  justify-content: space-between;
  color: #8f8e92;
  font-size: var(--t-md);
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.isc-facility-name {
  margin-top: 2px;
  font-size: var(--t-base);
  color: #d7d6da;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: clip;
  max-width: 290px;
}

.isc-facility-img {
  width: 54px;
  height: 54px;
  object-fit: cover;
}

.isc-loc {
  background: #0f0d13;
}

.isc-loc .isc-label {
  padding: 2px 6px 0 0;
}

.is-action {
  cursor: pointer;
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
</style>
