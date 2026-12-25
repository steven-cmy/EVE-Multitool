<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getType, pickLocale, type BlueprintActivity, type SdeBlueprintActivity, type SdeType } from '@/core/sde';
import { romanLevel } from '@/core/sde/format';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { materialQuantity } from '@/modules/industry/domain/manufacturing';

/**
 * 一个工业活动的输入 / 输出 / 技能 / 时间；「工业」和「流程」标签共用。
 * 只有制造活动会按 ME 和流程数换算材料数量（反应、发明没有 ME）。
 */
const props = defineProps<{
  activity: BlueprintActivity;
  data: SdeBlueprintActivity;
  /** 材料效率 0～10，仅制造有效 */
  me?: number;
  runs?: number;
  /** 传入后输入表改为「物品 + 原始数量 + 总价」；数量不吃 ME / 技能加成，价格口径由调用方决定 */
  prices?: Map<number, number>;
}>();

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

const types = ref<Map<number, SdeType>>(new Map());

const ids = computed(() => [
  ...new Set([
    ...(props.data.materials ?? []).map((entry) => entry.typeID),
    ...(props.data.products ?? []).map((entry) => entry.typeID),
    ...(props.data.skills ?? []).map((entry) => entry.typeID),
  ]),
]);

watch(
  ids,
  async (list) => {
    const entries = await Promise.all(list.map((id) => getType(id).catch(() => undefined)));
    if (list === ids.value) {
      types.value = new Map(
        entries.filter((entry): entry is SdeType => !!entry).map((entry) => [entry.typeID, entry]),
      );
    }
  },
  { immediate: true },
);

const nameOf = (typeID: number): string => {
  const type = types.value.get(typeID);
  return type ? pickLocale(type.name, lang.value) : String(typeID);
};

const applyMe = computed(() => props.activity === 'manufacturing');
const runCount = computed(() => Math.max(1, props.runs ?? 1));

const materials = computed(() =>
  (props.data.materials ?? []).map((entry) => ({
    ...entry,
    total: applyMe.value
      ? materialQuantity(entry.quantity, runCount.value, props.me ?? 0, 1)
      : entry.quantity * runCount.value,
  })),
);

const priced = computed(() => props.prices !== undefined);
/** 材料总价；该物品没有价格时为 undefined（显示占位符） */
const totalPrice = (typeID: number, quantity: number): number | undefined => {
  const unit = props.prices?.get(typeID);
  return unit === undefined ? undefined : unit * quantity;
};

/** 总计：只累加有价格的材料；没有价格的材料数量单独提示 */
const grandTotal = computed(() => {
  let sum = 0;
  let missing = 0;
  for (const entry of props.data.materials ?? []) {
    const value = totalPrice(entry.typeID, entry.quantity);
    if (value === undefined) missing += 1;
    else sum += value;
  }
  return { sum, missing };
});

const fmt =(value: number) => value.toLocaleString(uiLang.value);
</script>

<template>
  <div class="activity">
    <dl v-if="data.time" class="activity-meta">
      <div v-if="data.time">
        <dt>{{ i18n.t('types.process.time') }}</dt>
        <dd class="num">{{ formatJobDuration(data.time) }}</dd>
      </div>
    </dl>

    <section v-if="materials.length > 0" class="activity-part">
      <h4>{{ i18n.t('types.process.inputs') }}</h4>
      <table class="activity-table">
        <thead>
          <tr>
            <th>{{ i18n.t('types.process.item') }}</th>
            <th class="num">{{ i18n.t('types.process.baseQuantity') }}</th>
            <th v-if="priced" class="num">{{ i18n.t('types.process.totalPrice') }}</th>
            <th v-if="!priced && (applyMe || runCount > 1)" class="num">
              {{ i18n.t('types.process.totalQuantity') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="entry in materials" :key="entry.typeID">
            <td><TypeLabel :type-id="entry.typeID" :name="nameOf(entry.typeID)" /></td>
            <td class="num">{{ fmt(entry.quantity) }}</td>
            <td v-if="priced" class="num"><PriceText :value="totalPrice(entry.typeID, entry.quantity)" /></td>
            <td v-if="!priced && (applyMe || runCount > 1)" class="num">{{ fmt(entry.total) }}</td>
          </tr>
        </tbody>
        <tfoot v-if="priced">
          <tr class="activity-total">
            <th scope="row">
              {{ i18n.t('types.process.grandTotal') }}
              <span v-if="grandTotal.missing > 0" class="activity-total-note">
                {{ i18n.t('types.process.unpricedNote', { count: grandTotal.missing }) }}
              </span>
            </th>
            <td></td>
            <td class="num"><PriceText :value="grandTotal.missing >= materials.length ? undefined : grandTotal.sum" /></td>
          </tr>
        </tfoot>
      </table>
    </section>

    <section v-if="(data.products ?? []).length > 0" class="activity-part">
      <h4>{{ i18n.t('types.process.outputs') }}</h4>
      <ul class="activity-list">
        <li v-for="entry in data.products" :key="entry.typeID">
          <TypeLabel :type-id="entry.typeID" :name="nameOf(entry.typeID)" :variation="activity === 'invention' || activity === 'copying' ? 'bpc' : undefined" />
          <span class="num activity-meta-inline">×{{ fmt(entry.quantity) }}</span>
          <span v-if="entry.probability !== undefined" class="num activity-meta-inline">
            {{ (entry.probability * 100).toFixed(entry.probability * 100 % 1 ? 1 : 0) }}%
          </span>
        </li>
      </ul>
    </section>

    <section v-if="(data.skills ?? []).length > 0" class="activity-part">
      <h4>{{ i18n.t('types.process.skills') }}</h4>
      <ul class="activity-list">
        <li v-for="entry in data.skills" :key="entry.typeID">
          <TypeLabel :type-id="entry.typeID" :name="nameOf(entry.typeID)" :icon="false" />
          <span class="num activity-meta-inline">{{ romanLevel(entry.level) }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.activity {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}

/* 时间 / 输入 / 输出 / 技能 各自成区，之间用分隔线 */
.activity > * + * {
  padding-top: var(--s5);
  border-top: 2px solid var(--line);
}

.activity-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s7);
  margin: 0;
}

.activity-meta dt {
  font-size: var(--t-xs);
  color: var(--dim);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.activity-meta dd {
  margin: 0;
}

.activity-part h4 {
  margin: 0 0 var(--s3);
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--warn);
  text-transform: uppercase;
}

.activity-table {
  width: 100%;
  border-collapse: collapse;
}

.activity-table th {
  text-align: left;
  font-size: var(--t-xs);
  font-weight: 500;
  color: var(--dim);
  padding: var(--s2) var(--s3);
  border-bottom: 1px solid var(--line);
}

.activity-table td {
  padding: var(--s2) var(--s3);
  border-bottom: 1px solid var(--line-soft);
}

.activity-table tfoot th {
  color: var(--text);
  font-size: var(--t-sm);
  border-top: 1px solid var(--line);
  border-bottom: 0;
}

.activity-table tfoot td {
  border-top: 1px solid var(--line);
  border-bottom: 0;
  font-weight: 600;
}

.activity-total-note {
  display: block;
  color: var(--dim);
  font-size: var(--t-xs);
  font-weight: normal;
}

.activity-table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.activity-list {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.activity-list li {
  display: flex;
  align-items: center;
  gap: var(--s4);
}

.activity-meta-inline {
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
