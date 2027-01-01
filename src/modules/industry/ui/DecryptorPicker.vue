<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/**
 * 解码器选择弹窗（发明、逆向共用）：点示意图上的解码器槽位打开。
 * 每一行是一种解码器（含“不用”），显示它对成功率、产出 ME / TE / 流程数的影响、价格和每流程期望成本；
 * 可以手选，也可以选“自动最优”（每流程期望成本最低、查得到价格的那个）。
 * 窄屏里每行折成两列，弹窗按屏宽收缩，手机上也能用。
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import type { DecryptorRow } from '@/modules/industry/domain/jobs/invention/invention';

const props = defineProps<{
  show: boolean;
  rows: DecryptorRow[];
  /** 手选的解码器 typeID；null = 不用 */
  selected: number | null;
  /** 是否在用“自动最优” */
  auto: boolean;
  /** 自动模式下现在选中的那一行（给“自动”一项标注当前结果） */
  autoRow?: DecryptorRow;
  nameOf: (typeID: number) => string;
  /** 查不到价格的解码器标出来（价格按 0 算，成本偏低） */
  hasPrice: (typeID: number) => boolean;
}>();
const emit = defineEmits<{
  'update:show': [value: boolean];
  choose: [typeID: number | null];
  auto: [];
}>();
const i18n = useI18n();

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
const keyOf = (row: DecryptorRow) => row.option.decryptor?.typeID ?? 0;
const isSelected = (row: DecryptorRow) => !props.auto && (row.option.decryptor?.typeID ?? null) === props.selected;
const autoName = computed(() =>
  props.autoRow?.option.decryptor ? props.nameOf(props.autoRow.option.decryptor.typeID) : i18n.t('invention.noDecryptor'),
);
const pick = (row: DecryptorRow) => {
  emit('choose', row.option.decryptor?.typeID ?? null);
  emit('update:show', false);
};
const pickAuto = () => {
  emit('auto');
  emit('update:show', false);
};
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    :title="i18n.t('invention.picker.title')"
    :style="{ width: 'min(760px, 94vw)' }"
    :segmented="{ content: true }"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <div class="dp-list">
      <button type="button" class="dp-row dp-auto" :class="{ 'is-selected': auto }" @click="pickAuto">
        <span class="dp-name">
          <span>
            <b>{{ i18n.t('invention.picker.auto') }}</b>
            <small>{{ i18n.t('invention.picker.autoHint', { name: autoName }) }}</small>
          </span>
        </span>
      </button>
      <button
        v-for="row in rows"
        :key="keyOf(row)"
        type="button"
        class="dp-row"
        :class="{ 'is-selected': isSelected(row), 'is-best': row.best }"
        @click="pick(row)"
      >
        <span class="dp-name">
          <template v-if="row.option.decryptor">
            <TypeImage :typeid="row.option.decryptor.typeID" class="dp-icon" />
            <span>
              <b>{{ nameOf(row.option.decryptor.typeID) }}</b>
              <small v-if="!hasPrice(row.option.decryptor.typeID)" class="dp-warn">{{ i18n.t('invention.picker.noPrice') }}</small>
            </span>
          </template>
          <b v-else>{{ i18n.t('invention.noDecryptor') }}</b>
          <n-tag v-if="row.best" size="tiny" type="success" :bordered="false">{{ i18n.t('invention.best') }}</n-tag>
        </span>
        <span class="dp-cell">
          <small>{{ i18n.t('invention.chance') }}</small>
          <b class="num">{{ percent(row.plan.probability) }}</b>
          <small v-if="row.option.decryptor">×{{ row.option.decryptor.probabilityMultiplier }}</small>
        </span>
        <span class="dp-cell">
          <small>ME / TE / {{ i18n.t('invention.runsShort') }}</small>
          <b class="num">{{ row.plan.me }} / {{ row.plan.te }} / {{ row.plan.runs }}</b>
          <small v-if="row.option.decryptor" class="num">
            {{ signed(row.option.decryptor.meModifier) }} / {{ signed(row.option.decryptor.teModifier) }} / {{ signed(row.option.decryptor.runsModifier) }}
          </small>
        </span>
        <span class="dp-cell">
          <small>{{ i18n.t('invention.decryptorPrice') }}</small>
          <b class="num"><PriceText inline :value="row.option.price" /></b>
        </span>
        <span class="dp-cell">
          <small>{{ i18n.t('invention.perRun') }}</small>
          <b class="num"><PriceText inline :value="row.plan.expectedPerRun" /></b>
        </span>
      </button>
    </div>
    <p class="dp-note">{{ $t('help.about') }}<HelpHint :label="$t('help.about')">{{ i18n.t('invention.compareNote') }}</HelpHint></p>
  </n-modal>
</template>

<style scoped>
.dp-list {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  max-height: min(60vh, 520px);
  overflow-y: auto;
}

.dp-row {
  display: grid;
  grid-template-columns: minmax(150px, 1.6fr) repeat(4, minmax(0, 1fr));
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) var(--s3);
  text-align: left;
  font: inherit;
  color: var(--text);
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
}

.dp-row:hover,
.dp-row:focus-visible {
  border-color: var(--accent, #4a9);
  outline: none;
}

.dp-row.is-selected {
  border-color: var(--accent, #4a9);
  background: color-mix(in srgb, var(--accent, #4a9) 12%, var(--panel-inset));
}

.dp-auto {
  grid-template-columns: 1fr;
}

.dp-name {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s2);
  min-width: 0;
}

.dp-name span {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dp-icon {
  width: 32px;
  height: 32px;
  flex: none;
}

.dp-icon :deep(img) {
  width: 32px;
  height: 32px;
}

.dp-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

small {
  color: var(--muted);
  font-size: var(--t-xs);
}

.dp-warn {
  color: var(--danger, #d76a6a);
}

.dp-note {
  margin: var(--s3) 0 0;
  color: var(--muted);
  font-size: var(--t-sm);
}

@media (max-width: 640px) {
  .dp-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dp-name {
    grid-column: 1 / -1;
  }

  .dp-auto {
    grid-template-columns: 1fr;
  }
}
</style>
