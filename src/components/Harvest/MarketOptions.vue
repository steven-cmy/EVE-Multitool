<template>
  <div class="market-options">
    <MarketLocationPicker />
    <n-radio-group :value="basis" size="small" @update:value="onBasis">
      <n-radio-button v-for="option in options" :key="option.value" :value="option.value">
        {{ option.label }}
      </n-radio-button>
    </n-radio-group>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import MarketLocationPicker from '@/components/Market/MarketLocationPicker.vue';
import {
  PRICE_BASES,
  writePriceBasis,
  type PriceBasis,
} from '@/components/Harvest/priceBasis';

const basis = defineModel<PriceBasis>({ required: true });

const i18n = useI18n();

const options = computed(() =>
  PRICE_BASES.map((value) => ({
    value,
    label: i18n.t(`market.basis.${value}`),
  })),
);

const onBasis = (next: PriceBasis) => {
  basis.value = next;
  writePriceBasis(next);
};
</script>

<style scoped>
.market-options {
  display: flex;
  align-items: center;
  gap: var(--s5);
  flex-wrap: wrap;
}

.market-options :deep(.market-location) {
  flex: 1 1 auto;
}

/* Naive 的 button 型 radio-group 是 block + inline-block 子元素，
   相邻元素之间没有空白，320px 下不会自动换行；这里改成 flex + wrap */
.market-options :deep(.n-radio-group) {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

@media (max-width: 600px) {
  .market-options {
    align-items: flex-start;
    flex-direction: column;
  }

  .market-options :deep(.n-radio-group) {
    width: 100%;
  }
}
</style>
