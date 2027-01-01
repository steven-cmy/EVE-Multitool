<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 图纸拷贝挂合同卖时的费用：挂几天、每份放几张，费率不填就按技能估 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { CONTRACT_DAYS, contractRates, type ContractSettings } from '@/modules/industry/domain/plan/contractFees';
import { usePriceStore } from '@/modules/industry/store/PriceStore';
import type { TradeFees } from '@/modules/industry/store/useTradeFees';

const props = defineProps<{ fees: TradeFees }>();
const i18n = useI18n();
const store = usePriceStore();
const settings = computed<ContractSettings>(() => store.profile.products.contract ?? {});
const days = computed(() => CONTRACT_DAYS.map((value) => ({ value, label: i18n.t('prices.contract.dayCount', { n: value }) })));
const FIELDS = [
  { key: 'salesTax', label: 'reaction.salesTax' },
  { key: 'brokerFee', label: 'reaction.brokerFee' },
] as const;
const percent = (rate: number | undefined) => (rate === undefined ? null : Math.round(rate * 1e5) / 1e3);
const bySkill = computed(() => contractRates(props.fees.contract.value));
const set = (patch: ContractSettings) =>
  void store.update((current) => ({ ...current, products: { ...current.products, contract: { ...current.products.contract, ...patch } } }));
</script>

<template>
  <div class="price-contract">
    <strong>{{ i18n.t('prices.contract.title') }}</strong>
    <div class="price-contract-fields">
      <label class="bp-field">
        <span>{{ i18n.t('prices.contract.days') }}</span>
        <n-select :value="fees.contract.value.days" :options="days" size="small" style="width: 110px" @update:value="(value: number) => set({ days: value })" />
      </label>
      <label class="bp-field">
        <span>{{ i18n.t('prices.contract.per') }}</span>
        <n-input-number
          :value="settings.perContract ?? null"
          :placeholder="i18n.t('prices.contract.all')"
          :min="1"
          :precision="0"
          :show-button="false"
          clearable
          size="small"
          style="width: 170px"
          @update:value="(value: number | null) => set({ perContract: value ?? undefined })"
        />
      </label>
      <label v-for="field in FIELDS" :key="field.key" class="bp-field">
        <span>{{ i18n.t(field.label) }}</span>
        <n-input-number
          :value="percent(settings[field.key])"
          :placeholder="i18n.t('prices.contract.estimate', { value: percent(bySkill[field.key]) })"
          :min="0"
          :max="100"
          :show-button="false"
          clearable
          size="small"
          style="width: 170px"
          @update:value="(value: number | null) => set({ [field.key]: value === null ? undefined : value / 100 })"
        />
      </label>
    </div>
    <p class="bp-note">{{ i18n.t('prices.contract.short') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('prices.contract.note') }}</HelpHint></p>
  </div>
</template>

<style scoped>
.price-contract {
  display: grid;
  gap: var(--s2);
}
.price-contract-fields {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s2) var(--s3);
}
</style>
