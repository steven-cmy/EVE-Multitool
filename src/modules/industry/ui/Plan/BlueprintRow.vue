<script setup lang="ts">
/**
 * 图纸来源：用已有的、自己拷贝、发明、买拷贝、买原版。compact 是树状图卡片里的两行，完整的多出价格和 ME、TE。
 * 成品本身就是图纸拷贝时没有来源可选：自己拷贝的写每张几个流程和 ME、TE，发明的在下面的发明设置里选。
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { blueprintWays } from '@/modules/industry/domain/plan/blueprints';
import type { LibraryEntry } from '@/modules/industry/domain/plan/library';
import type { PlanNode } from '@/modules/industry/domain/plan/resolve';
import type { BlueprintPrefs, BlueprintWay } from '@/modules/industry/domain/plan/types';
import { formatCompactPrice } from '@/shared/price/format';
import PriceText from '@/shared/price/PriceText.vue';
import IskInput from '@/shared/price/IskInput.vue';

const props = defineProps<{
  node: PlanNode;
  prefs?: BlueprintPrefs;
  /** 蓝图库里的这张图纸 */
  owned?: LibraryEntry;
  pricesLoading: boolean;
  compact?: boolean;
}>();
const emit = defineEmits<{ change: [patch: Partial<BlueprintPrefs>] }>();
const i18n = useI18n();
const whole = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 1 });

const goal = computed(() => props.node.recipe?.kind === 'blueprint');
const invents = computed(() => !!props.node.recipe?.invention);
const way = computed<BlueprintWay>(() => {
  const { node } = props;
  if (invents.value) return node.origin === 'library' ? 'own' : node.bpcPurchase ? 'buyCopy' : 'invent';
  return node.copying ? 'copy' : node.bpcPurchase ? 'buyCopy' : node.original ? 'buyOriginal' : 'own';
});
const relic = computed(() => !!props.node.recipe?.invention?.relic);
const labelOf = (value: BlueprintWay) => i18n.t(`plan.bp.way.${value === 'invent' && relic.value ? 'reverse' : value}`);
const options = computed(() =>
  blueprintWays(props.node.recipe!)
    // T2 库里没有的时候，没有“用已有的”
    .filter((value) => value !== 'own' || !invents.value || !!props.owned)
    .map((value) => ({ value, label: labelOf(value) })),
);
const levels = computed(() => (props.node.recipe?.kind === 'reaction' ? '' : `ME${props.node.me}/TE${props.node.te}`));
const text = computed(() => {
  const { node } = props;
  const copies = node.bpcPurchase ?? node.copying;
  if (copies) return copies.count > 0 ? i18n.t('plan.bp.copies', { n: whole(copies.count), runs: whole(copies.runs) }) : i18n.t('plan.bp.enough');
  if (node.original) return node.original.price === 0 ? i18n.t('plan.bp.enough') : i18n.t('plan.bp.one');
  if (node.invention && goal.value) return i18n.t('plan.bp.copies', { n: whole(node.runs), runs: whole(node.invention.bpcRuns) });
  if (node.invention) return i18n.t('plan.tree.bpc', { n: whole(node.invention.bpcCount) });
  if (node.origin === 'library') return i18n.t(node.blueprint?.original ? 'blueprint.owned.bpo' : 'blueprint.owned.bpc');
  return node.recipe?.kind === 'reaction' ? i18n.t('plan.bp.way.own') : i18n.t('plan.tree.src.assumed');
});
const cost = computed(() => props.node.bpcPurchase?.total ?? props.node.copying?.cost ?? props.node.original?.price);
/** 发明类的买价在下面的发明设置里填 */
const buys = computed(() => !invents.value && (way.value === 'buyCopy' || way.value === 'buyOriginal'));
const priceKey = computed(() => (way.value === 'buyOriginal' ? 'originalPrice' : 'copyPrice'));
const reference = computed(() => {
  const price = props.node.bpcPurchase?.unitPrice ?? props.node.original?.price;
  return price !== undefined && Number.isFinite(price) && price > 0 ? formatCompactPrice(price) : i18n.t('plan.bp.price');
});
const unknown = computed(() => !props.pricesLoading && cost.value !== undefined && Number.isNaN(cost.value));
const set = (key: 'me' | 'te' | 'runs' | 'copyPrice' | 'originalPrice', value: number | null) => emit('change', { [key]: value ?? undefined });
</script>

<template>
  <div class="bp-source" :class="{ 'is-compact': compact }" @click.stop>
    <div class="bp-source-line">
      <span>{{ text }}<template v-if="levels"> · {{ levels }}</template></span>
      <b v-if="cost !== undefined" class="num"><PriceText v-if="Number.isFinite(cost)" inline compact :value="cost" /><template v-else>—</template></b>
    </div>
    <div v-if="goal && !invents" class="bp-source-line">
      <label
        >{{ i18n.t('plan.bp.runs') }}
        <n-input-number :value="node.copying?.runs" :min="1" :max="node.recipe!.maxProductionLimit" :precision="0" size="tiny" @update:value="(value: number | null) => set('runs', value)"
      /></label>
      <label>ME <n-input-number :value="node.me" :min="0" :max="10" :precision="0" size="tiny" @update:value="(value: number | null) => set('me', value)" /></label>
      <label>TE <n-input-number :value="node.te" :min="0" :max="20" :precision="0" size="tiny" @update:value="(value: number | null) => set('te', value)" /></label>
    </div>
    <div v-else-if="!goal" class="bp-source-line">
      <n-select :value="way" :options="options" size="tiny" class="bp-source-way" :aria-label="i18n.t('plan.bp.title')" @update:value="(value: BlueprintWay) => emit('change', { way: value })" />
      <template v-if="!compact && buys">
        <template v-if="node.recipe!.kind === 'manufacturing'">
          <label>ME <n-input-number :value="node.me" :min="0" :max="10" :precision="0" size="tiny" @update:value="(value: number | null) => set('me', value)" /></label>
          <label>TE <n-input-number :value="node.te" :min="0" :max="20" :precision="0" size="tiny" @update:value="(value: number | null) => set('te', value)" /></label>
        </template>
        <label v-if="way === 'buyCopy'"
          >{{ i18n.t('plan.bp.runs') }}
          <n-input-number :value="prefs?.runs" :min="1" :max="node.recipe!.maxProductionLimit" :precision="0" size="tiny" clearable :placeholder="String(node.bpcPurchase?.runs ?? '')" @update:value="(value: number | null) => set('runs', value)"
        /></label>
        <label :title="i18n.t('plan.bp.priceTip')"
          >{{ i18n.t('plan.bp.price') }}
          <IskInput :value="prefs?.[priceKey]" :precision="0" size="tiny" clearable class="bp-source-price" :placeholder="reference" @update:value="(value: number | null) => set(priceKey, value)"
        /></label>
      </template>
    </div>
    <template v-if="!compact">
      <p v-if="unknown" class="bp-note bp-warn">{{ i18n.t('plan.bp.noPrice') }}</p>
      <p v-if="way === 'copy'" class="bp-note">{{ i18n.t(goal ? 'plan.copy.levels' : owned?.original ? 'plan.bp.copyNote' : 'plan.bp.copyAssumed') }}</p>
      <p v-else-if="way === 'buyOriginal'" class="bp-note">{{ i18n.t('plan.bp.originalNote') }}</p>
    </template>
  </div>
</template>

<style scoped>
.bp-source {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  font-size: var(--t-sm);
}
.bp-source.is-compact {
  gap: 4px;
  font-size: 12px;
}
.bp-source-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px var(--s3);
  min-width: 0;
}
.is-compact .bp-source-line {
  flex-wrap: nowrap;
  justify-content: space-between;
  white-space: nowrap;
}
.is-compact .bp-source-line > span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.bp-source-way {
  width: 180px;
}
.is-compact .bp-source-way {
  width: 100%;
}
.bp-source label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-soft);
}
.bp-source label :deep(.n-input-number) {
  width: 84px;
}
.bp-source label :deep(.bp-source-price) {
  width: 140px;
}
.bp-source p {
  margin: 0;
}
</style>
