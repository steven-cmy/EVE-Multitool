<template>
  <n-radio-group
    v-model:value="marketStore.priceMethod"
    size="small"
    :aria-label="i18n.t('market.priceMethod.label')"
    :title="i18n.t('market.priceMethod.note')"
  >
    <n-radio-button v-for="method in PRICE_METHODS" :key="method" :value="method">
      {{ i18n.t(`market.priceMethod.${method}`) }}
    </n-radio-button>
  </n-radio-group>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useMarketStore } from '@/stores/MarketStore';
import { PRICE_METHODS } from '@/tools/market/priceMethod';

const i18n = useI18n();
const marketStore = useMarketStore();
</script>
