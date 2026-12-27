<template>
  <section class="mut" role="dialog" :aria-label="i18n.t('fitting.mutation.title')">
    <header class="mut-head">
      <img :src="icon" alt="" />
      <div class="mut-names">
        <b>{{ name }}</b>
        <span>{{ baseName }}</span>
        <span>{{ mutaplasmidName }}</span>
      </div>
      <button
        type="button"
        class="mut-close"
        :aria-label="i18n.t('fitting.window.close')"
        @click="emit('close')"
      >
        ×
      </button>
    </header>

    <div class="mut-rows">
      <div v-for="row in rows" :key="row.attribute" class="mut-row">
        <div class="mut-line">
          <span class="mut-label">{{ row.label }}</span>
          <span class="mut-change num" :class="changeClass(row)">{{ change(row) }}</span>
        </div>
        <div class="mut-line">
          <div class="mut-slider">
            <i
              v-if="basePosition(row) !== undefined"
              class="mut-base"
              :style="{ left: `${basePosition(row)! * 100}%` }"
              v-tip="i18n.t('fitting.mutation.base', { value: text(row, row.base) })"
            ></i>
            <n-slider
              :value="Math.round(position(row, row.value) * STEPS)"
              :min="0"
              :max="STEPS"
              :step="1"
              :tooltip="false"
              @update:value="(value: number) => onSlide(row, value)"
            />
          </div>
          <n-input-number
            class="mut-input"
            size="tiny"
            :value="Number(toDisplay(row.unitID, row.value).toPrecision(6))"
            :min="limits(row)[0]"
            :max="limits(row)[1]"
            :step="step(row)"
            :input-props="{ 'aria-label': row.label }"
            @update:value="(value: number | null) => onInput(row, value)"
          />
        </div>
        <div class="mut-line mut-ends num">
          <span>{{ text(row, worst(row)) }}</span>
          <span>{{ text(row, best(row)) }}</span>
        </div>
      </div>
    </div>

    <footer class="mut-actions">
      <n-button size="tiny" @click="emit('reset')">
        {{ i18n.t('fitting.mutation.reset') }}
      </n-button>
      <n-button size="tiny" @click="emit('random')">
        {{ i18n.t('fitting.mutation.random') }}
      </n-button>
      <n-button size="tiny" @click="emit('undo')">
        {{ i18n.t('fitting.mutation.undo') }}
      </n-button>
      <n-button size="tiny" @click="emit('copy')">
        {{ i18n.t('fitting.mutation.copy') }}
      </n-button>
      <n-button size="tiny" @click="emit('revert')">
        {{ i18n.t('fitting.mutation.revert', { name: baseName }) }}
      </n-button>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { getImageUrl } from '@/core/images';
import { formatAttributeValue } from '@/core/sde/format';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { fromDisplay, toDisplay } from '@/modules/fitting/domain/mutation';
import type { MutationRow } from '@/modules/fitting/ui/useFitMutation';

/** 突变属性编辑：每项一条滑块（左差右好）加数字框，改动直接反映到装配上 */

const STEPS = 1000;

const props = defineProps<{
  typeID: number;
  name: string;
  baseName: string;
  mutaplasmidName: string;
  rows: MutationRow[];
}>();

const emit = defineEmits<{
  change: [attribute: number, value: number];
  reset: [];
  random: [];
  undo: [];
  copy: [];
  revert: [];
  close: [];
}>();

const i18n = useI18n();
const langStore = useLanguageStore();
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

const icon = computed(() =>
  getImageUrl({ id: props.typeID, category: 'types', variation: 'icon', size: 64 }),
);

const worst = (row: MutationRow): number => (row.highIsGood ? row.low : row.high);
const best = (row: MutationRow): number => (row.highIsGood ? row.high : row.low);

const position = (row: MutationRow, value: number): number =>
  Math.min(1, Math.max(0, (value - worst(row)) / (best(row) - worst(row))));

/** 基础值在范围外（只会变好或只会变坏的质体）时不画标记 */
const basePosition = (row: MutationRow): number | undefined =>
  row.base >= row.low && row.base <= row.high ? position(row, row.base) : undefined;

const text = (row: MutationRow, value: number): string =>
  formatAttributeValue(value, row.unitID, uiLang.value, row.unitName).text;

const limits = (row: MutationRow): [number, number] => {
  const ends = [row.low, row.high].map((value) => toDisplay(row.unitID, value));
  return [Math.min(...ends), Math.max(...ends)];
};

/** 数字框一次加减约为范围的 1/50，取整到 1、2、5 */
const step = (row: MutationRow): number => {
  const [low, high] = limits(row);
  const raw = (high - low) / 50;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / unit;
  return Number(((lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * unit).toPrecision(2));
};

const onSlide = (row: MutationRow, slid: number) => {
  const value =
    slid <= 0
      ? worst(row)
      : slid >= STEPS
        ? best(row)
        : Number((worst(row) + (slid / STEPS) * (best(row) - worst(row))).toPrecision(7));
  emit('change', row.attribute, value);
};

const onInput = (row: MutationRow, shown: number | null) => {
  if (shown !== null) {
    emit('change', row.attribute, fromDisplay(row.unitID, shown));
  }
};

/** 相对基础值的变化百分比（按属性原值算） */
const ratio = (row: MutationRow): number => (row.value / row.base - 1) * 100;
const change = (row: MutationRow): string => {
  const percent = Number(ratio(row).toFixed(2));
  return `${percent > 0 ? '+' : ''}${percent.toLocaleString(uiLang.value)}%`;
};
const changeClass = (row: MutationRow) => {
  if (Math.abs(ratio(row)) < 0.005) {
    return undefined;
  }
  return row.value > row.base === row.highIsGood ? 'is-better' : 'is-worse';
};
</script>

<style scoped>
.mut {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--line-strong);
  background: var(--panel);
  color: var(--text);
}

.mut-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px;
  border-bottom: 1px solid var(--line);
  background: var(--panel-inset);
}

.mut-head img {
  flex: none;
  width: 40px;
  height: 40px;
}

.mut-names {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  color: var(--muted);
  font-size: var(--t-xs);
}

.mut-names b {
  color: var(--text);
  font-size: var(--t-sm);
}

.mut-close {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--t-lg);
  cursor: pointer;
}

.mut-close:hover {
  color: var(--text);
}

.mut-rows {
  flex: 1;
  min-height: 0;
  padding: 4px 10px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.mut-row {
  padding: 6px 0;
  border-top: 1px solid var(--line-soft);
}

.mut-row:first-child {
  border-top: 0;
}

.mut-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.mut-label {
  min-width: 0;
  color: var(--text-soft);
  font-size: var(--t-sm);
}

.mut-change {
  flex: none;
  color: var(--muted);
  font-size: var(--t-xs);
}

.mut-change.is-better {
  color: var(--ok);
}

.mut-change.is-worse {
  color: var(--danger);
}

.mut-slider {
  position: relative;
  flex: 1;
  min-width: 0;
}

.mut-base {
  position: absolute;
  top: 50%;
  width: 2px;
  height: 14px;
  background: var(--text-soft);
  transform: translate(-50%, -50%);
}

.mut-input {
  flex: none;
  width: 108px;
}

.mut-ends {
  padding-right: 118px;
  color: var(--muted);
  font-size: var(--t-xs);
}

.mut-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--line);
}
</style>
