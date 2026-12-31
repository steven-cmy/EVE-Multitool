<template>
  <div v-if="type" class="type-market">
    <!-- 星系在市场页右上角选；这里选粒度：星系 / 星域 / 全宇宙。PLEX 之类只有全宇宙市场 -->
    <div class="type-market-bar">
      <span v-if="global" class="market-global">{{ i18n.t('market.globalMarket') }}</span>
      <n-radio-group
        v-else
        :value="marketStore.mode"
        size="small"
        @update:value="marketStore.setMode"
      >
        <n-radio-button value="hub">{{ i18n.t('market.scope.system') }}</n-radio-button>
        <n-radio-button value="region">{{ i18n.t('market.scope.region') }}</n-radio-button>
        <n-radio-button value="universe">{{ i18n.t('market.scope.universe') }}</n-radio-button>
      </n-radio-group>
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
        name="contracts"
        :tab="i18n.t('market.tab.contracts')"
        display-directive="show:lazy"
      >
        <TypeContracts :key="type.typeID" :type-id="type.typeID" :location="scopeLocation" />
      </n-tab-pane>
      <!-- 标签不随粒度增减，否则正在看分析时切到全宇宙，标签和内容会一起消失 -->
      <n-tab-pane
        name="analysis"
        :tab="i18n.t('market.tab.analysis')"
        display-directive="show:lazy"
      >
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
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import MarketOrderList from './MarketOrderList.vue';
import TypeMarketAnalysis from './TypeMarketAnalysis.vue';
import TypeContracts from './contracts/TypeContracts.vue';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps<{ type?: SdeType }>();

const i18n = useI18n();
const marketStore = useMarketPageStore();

const sub = ref<'orders' | 'contracts' | 'analysis'>('orders');
keepOnBack('market.sub', sub);

/** PLEX 之类的全宇宙市场：没有星域和交易中心可选 */
const global = computed(() => props.type !== undefined && isGlobalMarketType(props.type.typeID));

/** 全宇宙市场：看订单列表（没有单一地点）；行情分析的历史用所有星域合并的，订单统计看所选星系所在的星域 */
const universe = computed(() =>
  !global.value && marketStore.mode === 'universe' ? ('all' as const) : undefined,
);

const location = computed(() =>
  marketLocationFor(marketStore.location, props.type?.typeID ?? 0),
);

/** 合同标签里「只看所选地点」用的地点；全宇宙或 PLEX 没有单一地点 */
const scopeLocation = computed(() =>
  global.value || universe.value ? undefined : location.value,
);

const ordersKey = computed(() =>
  [props.type?.typeID, location.value.regionId, location.value.stationId ?? 0, location.value.systemId ?? 0, universe.value ?? ''].join('|'),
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
