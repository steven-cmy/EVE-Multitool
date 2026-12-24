<script setup lang="ts">
/** 工业页和生产计划共用的价格设置：材料、产物各一行，下面列出当前用到的物品单价 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { PriceSide } from '@/modules/industry/domain/plan/types';
import type { PricedItem } from '@/modules/industry/domain/prices';
import { usePriceStore } from '@/modules/industry/store/PriceStore';
import type { IndustryPrices } from '@/modules/industry/store/useIndustryPrices';
import PriceCell from '@/modules/industry/ui/price/PriceCell.vue';
import PriceSideFields from '@/modules/industry/ui/price/PriceSideFields.vue';
import type { TradeFees } from '@/modules/industry/store/useTradeFees';
import ContractFeeFields from '@/modules/industry/ui/price/ContractFeeFields.vue';
import TradeFeeFields from '@/modules/industry/ui/price/TradeFeeFields.vue';
import StoredPricesDialog from '@/modules/industry/ui/price/StoredPricesDialog.vue';

const props = withDefaults(
  defineProps<{
    prices: IndustryPrices;
    /** 当前用到的材料和产物；不属于这批取价的物品不要传 */
    materials?: number[];
    products?: number[];
    nameOf: (typeID: number) => string;
    /** 要算利润的页面传入，显示销售税和中介费 */
    fees?: TradeFees;
    /** 有要挂合同卖的图纸拷贝 */
    contract?: boolean;
    /** 页面别处已经列出单价时不再列一遍 */
    list?: boolean;
  }>(),
  { materials: () => [], products: () => [], fees: undefined, list: true },
);
const i18n = useI18n();
const store = usePriceStore();
const table = ref(false);

const manualCount = computed(() => Object.keys(store.profile.overrides).length);
const storedCount = computed(() => Object.keys(store.stored).length);
const rows = computed(() => {
  const of = (side: 'materials' | 'products', ids: number[]) =>
    [...new Set(ids)].map((typeID): { key: string; side: 'materials' | 'products'; typeID: number; item?: PricedItem } => ({
      key: `${side}-${typeID}`,
      side,
      typeID,
      item: props.prices.items[side].value.get(typeID),
    }));
  return [...of('materials', props.materials), ...of('products', props.products)];
});
const missing = computed(() => (props.prices.loading.value ? 0 : rows.value.filter((row) => !row.item).length));
/** 存进价格表的是市场价，材料和产物各按自己的口径 */
const marketPrices = computed(() => {
  const result: Record<number, number> = {};
  for (const side of ['products', 'materials'] as const) {
    const market = props.prices.marketOf(side);
    for (const typeID of props[side]) {
      const price = market.get(typeID);
      if (price !== undefined) result[typeID] = price;
    }
  }
  return result;
});
const setSide = (key: 'materials' | 'products', side: PriceSide) => void store.setSide(key, side);
</script>

<template>
  <section class="bp-card price-card">
    <div class="price-card-head">
      <h3>{{ i18n.t('prices.title') }}</h3>
      <span class="bp-note">{{ i18n.t('prices.shared') }}</span>
      <span class="price-card-actions">
        <n-button size="small" @click="table = true">{{ i18n.t('prices.table.open', { count: storedCount }) }}</n-button>
        <n-popconfirm v-if="manualCount" @positive-click="store.clearManual()">
          <template #trigger>
            <n-button size="small">{{ i18n.t('prices.restoreAll', { count: manualCount }) }}</n-button>
          </template>
          {{ i18n.t('prices.restoreAllConfirm') }}
        </n-popconfirm>
      </span>
    </div>
    <PriceSideFields :title="i18n.t('prices.materials')" :value="store.profile.materials" @change="(side) => setSide('materials', side)" />
    <PriceSideFields :title="i18n.t('prices.products')" :value="store.profile.products" @change="(side) => setSide('products', side)" />
    <TradeFeeFields v-if="fees" :fees="fees" />
    <ContractFeeFields v-if="fees && contract" :fees="fees" />
    <p v-if="prices.failed.value" class="bp-note bp-warn" role="status">{{ i18n.t('prices.failed') }}</p>
    <p v-if="missing" class="bp-note bp-warn" role="status">{{ i18n.t('prices.missing', { count: missing }) }}</p>
    <details v-if="list && rows.length" class="price-list" :open="missing > 0 || undefined">
      <summary>{{ i18n.t('prices.items', { count: rows.length }) }}</summary>
      <ul>
        <li v-for="row in rows" :key="row.key">
          <TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" />
          <PriceCell :type-id="row.typeID" :name="nameOf(row.typeID)" :item="row.item" :loading="prices.loading.value" />
        </li>
      </ul>
    </details>
    <StoredPricesDialog v-model:show="table" :market="marketPrices" :name-of="nameOf" />
  </section>
</template>

<style scoped>
.price-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
}
.price-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  margin-left: auto;
}
.price-list summary {
  cursor: pointer;
  font-size: var(--t-sm);
  color: var(--muted);
}
.price-list ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
  gap: var(--s1) var(--s5);
  margin: var(--s2) 0 0;
  padding: 0;
  list-style: none;
  font-size: var(--t-sm);
}
.price-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  min-width: 0;
}
</style>
