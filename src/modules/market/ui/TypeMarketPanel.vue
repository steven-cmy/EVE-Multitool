<template>
  <div v-if="type" class="type-market">
    <div class="type-market-bar">
      <span v-if="global" class="market-global">{{ i18n.t('market.globalMarket') }}</span>
      <MarketLocationPicker v-else universe />
    </div>

    <!-- 子标签只在点开时才挂载，订单与统计请求随之发出（数据层已缓存并合并在途请求） -->
    <n-tabs v-model:value="sub" type="line" size="small" class="type-market-tabs">
      <n-tab-pane name="orders" :tab="i18n.t('market.tab.orders')" display-directive="show:lazy">
        <MarketOrderList
          :key="ordersKey"
          :type-id="type.typeID"
          :location="location"
          :universe="universe"
        />
      </n-tab-pane>
      <n-tab-pane
        v-if="!universe"
        name="analysis"
        :tab="i18n.t('market.tab.analysis')" display-directive="show:lazy">
        <TypeMarketAnalysis :type="type" />
      </n-tab-pane>
    </n-tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { isGlobalMarketType, marketLocationFor } from '@/core/capabilities/prices/globalMarket';
import type { SdeType } from '@/core/sde';
import { useMarketStore } from '@/shared/market/MarketStore';
import MarketLocationPicker from '@/shared/market/MarketLocationPicker.vue';
import MarketOrderList from './MarketOrderList.vue';
import TypeMarketAnalysis from './TypeMarketAnalysis.vue';

const props = defineProps<{ type?: SdeType }>();

const i18n = useI18n();
const marketStore = useMarketStore();

const sub = ref<'orders' | 'analysis'>('orders');

/** PLEX 之类的全宇宙市场：没有星域和交易中心可选 */
const global = computed(() => props.type !== undefined && isGlobalMarketType(props.type.typeID));

/** 全宇宙市场：看订单列表（没有单一地点，行情分析只对交易中心/星域有意义） */
const universe = computed(() =>
  !global.value && marketStore.mode === 'universe' ? marketStore.universeTab : undefined,
);

const location = computed(() =>
  marketLocationFor(marketStore.location, props.type?.typeID ?? 0),
);

const ordersKey = computed(() =>
  [props.type?.typeID, location.value.regionId, location.value.stationId ?? 0, universe.value ?? ''].join('|'),
);
</script>

<style scoped>
.type-market {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  min-width: 0;
}

.type-market-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
}

.market-global {
  font-size: var(--t-sm);
  color: var(--text);
}

.type-market-tabs :deep(.n-tab-pane) {
  padding-top: var(--s5);
}
</style>
