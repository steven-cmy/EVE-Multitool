<script setup lang="ts">
/** 卖出时的销售税和中介费：不填就按技能算，填了就用填的 */
import { useI18n } from 'vue-i18n';
import { usePriceStore } from '@/modules/industry/store/PriceStore';
import type { TradeFees } from '@/modules/industry/store/useTradeFees';

defineProps<{ fees: TradeFees }>();
const i18n = useI18n();
const store = usePriceStore();
const FIELDS = [
  { key: 'salesTax', label: 'reaction.salesTax' },
  { key: 'brokerFee', label: 'reaction.brokerFee' },
] as const;
const percent = (rate: number | undefined) => (rate === undefined ? null : Math.round(rate * 1e5) / 1e3);
const set = (key: 'salesTax' | 'brokerFee', value: number | null) =>
  void store.update((current) => ({
    ...current,
    products: { ...current.products, [key]: value === null ? undefined : value / 100 },
  }));
</script>

<template>
  <div class="price-fees">
    <label v-for="field in FIELDS" :key="field.key" class="bp-field">
      <span>{{ i18n.t(field.label) }}</span>
      <n-input-number
        :value="percent(store.profile.products[field.key])"
        :placeholder="i18n.t('prices.bySkill', { value: percent(fees.bySkill.value[field.key]) })"
        :min="0"
        :max="100"
        :show-button="false"
        clearable
        size="small"
        style="width: 170px"
        @update:value="(value: number | null) => set(field.key, value)"
      />
    </label>
    <span class="bp-note">{{ i18n.t('prices.bySkillNote') }}</span>
  </div>
</template>

<style scoped>
.price-fees {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s2) var(--s3);
}
</style>
