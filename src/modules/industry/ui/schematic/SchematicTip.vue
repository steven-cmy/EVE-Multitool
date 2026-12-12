<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { RowIcon } from '../IndustrySchematic.vue';

export interface TipItem {
  typeID: number;
  name: string;
  need: number;
  have: number;
}
export interface TipGroup {
  label: string;
  icon: RowIcon | 'outcome';
  items: TipItem[];
}

defineProps<{
  tip: { groups: TipGroup[]; price: number; volume: number };
  tipStyle: Record<string, string>;
  pinned: boolean;
}>();
const emit = defineEmits<{
  enter: [];
  leave: [];
  close: [];
  appraise: [];
}>();
const i18n = useI18n();

const fmtVolume = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });
</script>

<template>
  <div
    class="isc-tip"
    :class="{ 'is-below': tipStyle['--caret-below'] === '1' }"
    :style="tipStyle"
    @mouseenter="emit('enter')"
    @mouseleave="emit('leave')"
  >
    <template v-for="group in tip.groups" :key="group.label">
      <div class="isc-tip-head">
        <button v-if="pinned" type="button" class="isc-tip-close" :aria-label="i18n.t('industry.tip.close')" @click="emit('close')">✕</button>
        <svg v-if="group.icon === 'datacores'" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="7" /></svg>
        <svg v-else viewBox="0 0 16 16" width="16" height="16"><path d="M2 3 L7 9 L5 11 L0 5 Z M14 3 L9 9 L11 11 L16 5 Z M6 10 L4 15 H7 L8 11 L9 15 H12 L10 10 Z" /></svg>
        {{ group.label }}
      </div>
      <div v-for="item in group.items" :key="item.typeID" class="isc-tip-row">
        <TypeImage :typeid="item.typeID" class="isc-tip-icon" />
        <TypeLabel class="isc-tip-name" :type-id="item.typeID" :name="item.name" :icon="false" />
        <span class="isc-tip-count num" :class="{ 'is-short': item.have < item.need }">
          {{ item.have.toLocaleString('en-US') }} / {{ item.need.toLocaleString('en-US') }}
        </span>
      </div>
    </template>
    <div class="isc-tip-total">
      <span>{{ i18n.t('industry.tip.price') }}</span>
      <b class="num"><PriceText inline :value="tip.price" /></b>
    </div>
    <div class="isc-tip-total">
      <span>{{ i18n.t('industry.tip.volume') }}</span>
      <b class="num">{{ fmtVolume(tip.volume) }} m³</b>
    </div>
    <div class="isc-tip-actions">
      <button type="button" class="isc-tip-appraise" @click="emit('appraise')">
        {{ i18n.t('industry.tip.appraise') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.isc-tip {
  position: absolute;
  z-index: 20;
  min-width: 380px;
  max-width: 580px;
  padding: 8px 12px 10px;
  color: var(--text);
  background: var(--panel-sub);
  border: 1px solid var(--line);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.6);
  pointer-events: auto;
}

.isc-tip::after {
  content: '';
  position: absolute;
  left: var(--caret-x);
  bottom: -7px;
  width: 12px;
  height: 12px;
  background: var(--panel-sub);
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  transform: rotate(45deg);
}

.isc-tip.is-below::after {
  bottom: auto;
  top: -7px;
  transform: rotate(225deg);
}

.isc-tip-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: #8f8e92;
  font-size: var(--t-md);
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.isc-tip-head svg {
  fill: #8f8e92;
}

.isc-tip-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: var(--t-lg);
}

.isc-tip-icon,
.isc-tip-icon :deep(img) {
  width: 20px;
  height: 20px;
}

.isc-tip-name {
  flex: 1;
  white-space: nowrap;
}

.isc-tip-count {
  color: #8fe05a;
}

.isc-tip-count.is-short {
  color: #ff4310;
}

.isc-tip-total {
  display: flex;
  justify-content: space-between;
  margin-top: 12px;
  font-size: var(--t-lg);
  color: #a9a8ac;
}

.isc-tip-total b {
  font-weight: 400;
  color: #efeff1;
}

.isc-tip-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line-soft);
}

.isc-tip-appraise {
  padding: 4px 14px;
  border: 1px solid var(--accent-ring);
  background: rgba(255, 153, 0, 0.12);
  color: var(--accent-ring);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}

.isc-tip-appraise:hover {
  background: rgba(255, 153, 0, 0.22);
}

.isc-tip-close {
  margin-left: auto;
  order: 9;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}


@media (max-width: 720px) {
  .isc-tip {
    display: none;
  }
}
</style>
