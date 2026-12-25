<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeRender from '@/shared/type/TypeRender.vue';
import type { IndustryActivity } from '../IndustryActivityBar.vue';
import type { SchematicOutcome } from '../IndustrySchematic.vue';
import { clamp, iconUrl } from './helpers';

const props = defineProps<{
  dx: number;
  panelX: number;
  activity: IndustryActivity;
  isScience: boolean;
  product: {
    typeID?: number;
    name: string;
    quantity: number;
    isShip: boolean;
    unitPrice?: number;
    volume?: number;
  };
  outcomes?: SchematicOutcome[];
  outcomeIndex?: number;
  selectedOutcome?: SchematicOutcome;
  outcomeTitle: string;
  probabilityText: string;
  outcomeExtra?: { label: string; cost?: number; value?: string }[];
  outcomeStats?: boolean;
  outcomeFromMe?: number;
  outcomeFromTe?: number;
  outcomeMe?: number;
  outcomeTe?: number;
  outcomeRuns?: number;
  outcomeRunsLabel?: string;
}>();
const emit = defineEmits<{
  'show-tip': [key: string, x: number, y: number];
  'hide-tip': [];
  pick: [index: number];
}>();
const i18n = useI18n();

/** 发明和拷贝得到的是拷贝，研究的还是原来那张原版 */
const outcomeIcon = (outcome: SchematicOutcome) => (outcome.isItem ? 'icon' : ['copying', 'invention', 'reverse'].includes(props.activity) ? 'bpc' : 'bp');
const outcomePicker = ref(false);
const onPick = (index: number) => {
  outcomePicker.value = false;
  emit('pick', index);
};
const barWidth = (value: number, max: number) => `${clamp((value / max) * 100, 0, 100)}%`;
</script>

<template>
  <div
    class="isc-outcome"
    :class="{ 'is-science': isScience, 'is-ship': activity === 'manufacturing' && product.isShip }"
    :style="{ left: `${panelX + dx}px`, top: '123px', width: '408px', height: '252px' }"
  >
    <TypeRender
      v-if="activity === 'manufacturing' && product.isShip && product.typeID"
      :typeid="product.typeID"
      :size="512"
      class="isc-outcome-render"
    />
    <div class="isc-outcome-grid" />
    <div class="isc-outcome-head">{{ i18n.t('industry.outcome') }}</div>
    <div class="isc-outcome-name">
      <RouterLink
        v-if="product.typeID || selectedOutcome?.typeID"
        :to="{
          name: 'types-showinfo',
          params: { typeid: product.typeID || selectedOutcome?.typeID },
        }"
      >
        {{ activity === 'manufacturing' ? product.name || '—' : outcomeTitle }}
      </RouterLink>
      <template v-else>
        {{ activity === 'manufacturing' ? product.name || '—' : outcomeTitle }}
      </template>
    </div>

    <template v-if="activity === 'manufacturing'">
      <div v-if="!product.isShip" class="isc-outcome-box" @mouseenter="emit('show-tip', 'product', panelX + dx + 204, 123 + 86)" @mouseleave="emit('hide-tip')">
        <TypeImage v-if="product.typeID" :typeid="product.typeID" />
      </div>
      <div class="isc-outcome-qty num">x {{ product.quantity.toLocaleString('en-US') }}</div>
    </template>

    <template v-else>
      <div v-if="probabilityText" class="isc-outcome-prob">
        <b class="num">{{ probabilityText }}</b> {{ i18n.t('industry.successPerRun') }}
      </div>
      <div v-if="outcomeExtra?.length" class="isc-outcome-extra">
        <div v-for="line in outcomeExtra" :key="line.label">
          <span>{{ line.label }}</span>
          <b class="num"
            ><PriceText v-if="line.cost !== undefined" inline :value="line.cost" /><template
              v-else
              >{{ line.value }}</template
            ></b
          >
        </div>
      </div>
      <div class="isc-outcome-band" @click="outcomePicker = !outcomePicker">
        <div class="isc-outcome-box" :class="{ 'is-empty': !selectedOutcome }">
          <img v-if="selectedOutcome" :src="iconUrl(selectedOutcome.typeID, outcomeIcon(selectedOutcome))" alt="" />
          <i v-if="selectedOutcome" class="isc-badge" />
        </div>
        <div v-if="selectedOutcome" class="isc-outcome-qty num">x {{ product.quantity }}</div>
      </div>
      <div v-if="outcomeStats !== false" class="isc-outcome-foot">
        <div class="isc-stat">
          <svg viewBox="0 0 24 20" width="22" height="18"><path d="M3 6 L8 1 H16 L21 6 L12 18 Z" /></svg>
          <b class="num"><template v-if="outcomeFromMe !== undefined">{{ outcomeFromMe }} → </template>{{ outcomeMe ?? 0 }}%</b>
          <i :style="{ width: barWidth(outcomeMe ?? 0, 10) }" />
        </div>
        <div class="isc-outcome-runs">
          <span>{{ outcomeRunsLabel ?? i18n.t('industry.invention.runsLabel') }}</span>
          <b class="num">{{ outcomeRuns ?? 1 }}</b>
        </div>
        <div class="isc-stat">
          <svg viewBox="0 0 24 20" width="22" height="18"><path d="M6 1 H18 L12 10 L18 19 H6 L12 10 Z" /></svg>
          <b class="num"><template v-if="outcomeFromTe !== undefined">{{ outcomeFromTe }} → </template>{{ outcomeTe ?? 0 }}%</b>
          <i :style="{ width: barWidth(outcomeTe ?? 0, 20) }" />
        </div>
      </div>
    </template>
  </div>

  <div v-if="outcomePicker && outcomes" class="isc-picker" :style="{ left: `${836 + dx}px` }">
    <div class="isc-picker-title">{{ i18n.t('industry.selectOutcome') }}</div>
    <div
      v-for="(outcome, index) in outcomes"
      :key="outcome.typeID"
      class="isc-picker-row"
      :class="{ 'is-selected': index === outcomeIndex }"
      @click="onPick(index)"
    >
      <img :src="iconUrl(outcome.typeID, outcomeIcon(outcome))" alt="" />
      <span>{{ outcome.name }}</span>
      <i>i</i>
    </div>
  </div>
</template>

<style scoped>
.isc-outcome,
.isc-picker {
  position: absolute;
  z-index: 2;
}

.isc-outcome {
  background: linear-gradient(180deg, #0f0d13, #0b0a0e);
  border: 1px solid #5a3a10;
  overflow: hidden;
}

.isc-outcome::before,
.isc-outcome::after {
  content: '';
  position: absolute;
  width: 8px;
  height: 8px;
  border: 0 solid var(--accent);
}

.isc-outcome::before {
  right: 0;
  top: 0;
  border-width: 1px 1px 0 0;
}

.isc-outcome::after {
  left: 0;
  bottom: 0;
  border-width: 0 0 1px 1px;
}

.isc.is-science .isc-outcome {
  border-color: #1d3550;
}

.isc-outcome-grid {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, transparent 49.7%, #1d1c20 49.7% 50.3%, transparent 50.3%) 0 0 / 100% 100%,
    linear-gradient(0deg, transparent 49.7%, #1d1c20 49.7% 50.3%, transparent 50.3%) 0 0 / 100% 100%;
  opacity: 0.8;
}

.isc-outcome-render {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.9;
}

.isc-outcome.is-ship .isc-outcome-grid {
  display: none;
}

.isc-outcome-head {
  position: absolute;
  left: 16px;
  top: 10px;
  z-index: 1;
  color: var(--accent);
  font-size: var(--t-lg);
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.isc.is-science .isc-outcome-head {
  color: var(--blue);
}

.isc-outcome-name {
  position: absolute;
  left: 16px;
  top: 32px;
  z-index: 1;
  font-size: var(--t-xl);
  color: #efeff1;
}

.isc-outcome-name a {
  color: inherit;
  text-decoration: none;
}

.isc-outcome-name a:hover {
  color: var(--accent-ring);
  text-decoration: underline;
}

.isc-outcome-prob {
  position: absolute;
  left: 16px;
  top: 60px;
  z-index: 1;
  font-size: var(--t-base);
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: #dcdcdf;
}

.isc-outcome-prob b {
  font-weight: 400;
  color: var(--blue);
}

.isc-outcome-extra {
  position: absolute;
  left: 16px;
  right: 16px;
  top: 196px;
  z-index: 1;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: var(--t-xs);
  line-height: 14px;
  white-space: nowrap;
  color: #a9a8ac;
}

.isc-outcome-extra span {
  margin-right: 6px;
}

.isc-outcome-extra b {
  font-weight: 400;
  color: #e6e6e9;
}

.isc-outcome-box {
  position: absolute;
  left: 50%;
  top: 86px;
  z-index: 1;
  width: 80px;
  height: 80px;
  transform: translateX(-50%);
  display: grid;
  place-items: center;
  background: #1c1b1f;
}

.isc-outcome-box :deep(img),
.isc-outcome-box img {
  width: 72px;
  height: 72px;
}

.isc-outcome-box.is-empty {
  border: 1px solid #b0482a;
  background: repeating-linear-gradient(45deg, #7b3818 0 3px, #1a1314 3px 7px);
}

.isc-badge {
  position: absolute;
  left: 0;
  top: 0;
  width: 0;
  height: 0;
  border-top: 22px solid #b9741c;
  border-right: 22px solid transparent;
}

.isc-outcome-qty {
  position: absolute;
  left: 0;
  right: 0;
  top: 170px;
  z-index: 1;
  text-align: center;
  font-size: var(--t-xl);
  color: #e6e6e9;
}

.isc-outcome-band {
  position: absolute;
  left: 0;
  right: 0;
  top: 84px;
  height: 82px;
  cursor: pointer;
  background: linear-gradient(
    90deg,
    #142a3e 0,
    #11212e 6%,
    #0c1010 22%,
    #0c1010 78%,
    #11212e 94%,
    #152534 100%
  );
}

.isc-outcome-band .isc-outcome-box {
  top: 2px;
}

.isc-outcome-band .isc-outcome-qty {
  top: 84px;
  font-size: var(--t-xl);
}

.isc-outcome-foot {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 8px;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
}

.isc-stat {
  position: relative;
  min-width: 90px;
  white-space: nowrap;
  height: 30px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px;
  background: #0d1318;
  border: 1px solid #1b3550;
  overflow: hidden;
}

.isc-stat svg {
  fill: #d7d6da;
}

.isc-stat b {
  font-size: var(--t-lg);
  font-weight: 400;
  color: var(--blue);
}

.isc-stat i {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 4px;
  background: var(--blue);
}

.isc-outcome-runs {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: var(--t-md);
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: #a9a8ac;
}

.isc-outcome-runs {
  line-height: 15px;
}

.isc-outcome-runs b {
  font-size: var(--t-lg);
  font-weight: 400;
  color: #efeff1;
}

.isc-picker {
  left: 836px;
  top: 0;
  width: 330px;
  z-index: 30;
  background: #010101;
  border: 1px solid #302927;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
  max-height: 330px;
  overflow-y: auto;
}

.isc-picker-title {
  padding: 8px 10px;
  color: #a9a8ac;
  font-size: var(--t-lg);
}

.isc-picker-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 3px 10px;
  font-size: var(--t-lg);
  cursor: pointer;
}

.isc-picker-row:hover,
.isc-picker-row.is-selected {
  background: #1c1b1f;
}

.isc-picker-row img {
  width: 30px;
  height: 30px;
}

.isc-picker-row span {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
}

.isc-picker-row i {
  width: 14px;
  height: 14px;
  line-height: 14px;
  text-align: center;
  font-size: var(--t-sm);
  font-style: normal;
  color: #010101;
  background: #d7d6da;
  border-radius: 50%;
}
</style>
