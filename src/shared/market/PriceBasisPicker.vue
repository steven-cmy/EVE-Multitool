<template>
  <span class="price-basis-picker" :title="i18n.t('market.priceMethod.note')">
    <n-radio-group
      v-if="sides.length > 1"
      :value="basisSide(model)"
      size="small"
      :aria-label="i18n.t('market.priceSide.label')"
      @update:value="(side: PriceSide) => (model = makeBasis(side, basisMethod(model)))"
    >
      <n-radio-button v-for="side in sides" :key="side" :value="side">
        {{ i18n.t(`market.priceSide.${side}`) }}
      </n-radio-button>
    </n-radio-group>
    <n-radio-group
      :value="basisMethod(model)"
      size="small"
      :aria-label="i18n.t('market.priceMethod.label')"
      @update:value="(method: PriceMethod) => (model = makeBasis(basisSide(model), method))"
    >
      <n-radio-button v-for="method in PRICE_METHODS" :key="method" :value="method">
        {{ i18n.t(`market.priceMethod.${method}`) }}
      </n-radio-button>
    </n-radio-group>
  </span>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { PRICE_METHODS, type PriceMethod } from '@/shared/market/priceMethod';
import {
  basisMethod,
  basisSide,
  makeBasis,
  PRICE_SIDES,
  type PriceBasis,
  type PriceSide,
} from '@/shared/market/priceBasis';

/** 全站统一的价格口径选择：买单/卖单 + 最优价/5% 价 */
withDefaults(defineProps<{ sides?: readonly PriceSide[] }>(), { sides: () => PRICE_SIDES });
const model = defineModel<PriceBasis>({ required: true });
const i18n = useI18n();
</script>

<style scoped>
.price-basis-picker {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
</style>
