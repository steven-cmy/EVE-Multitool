<template>
  <div class="market-options">
    <MarketLocationPicker />
    <PriceBasisPicker v-model="basis" />
  </div>
</template>

<script setup lang="ts">
import MarketLocationPicker from '@/components/Market/MarketLocationPicker.vue';
import PriceBasisPicker from '@/components/Market/PriceBasisPicker.vue';
import type { PriceBasis } from '@/tools/market/priceBasis';

const basis = defineModel<PriceBasis>({ required: true });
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
