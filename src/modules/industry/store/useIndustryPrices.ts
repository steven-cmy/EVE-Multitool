import { computed, onMounted, ref, shallowRef, watch, type Ref } from 'vue';
import { getMarketStatsBatch, type MarketLocation, type MarketStats } from '@/core/capabilities/prices';
import { priceValues, resolvePrices } from '@/modules/industry/domain/prices';
import { usePriceStore } from '@/modules/industry/store/PriceStore';

/**
 * 一批物品按共用价格设置取价；`items` 带来源，`prices` 只有数字。没有价格的物品两边都不在
 * apart：没有市场分类的物品（T3 古文物）。和别的物品放进同一个批量请求会整批失败，所以单独查，结果合在一起
 */
export function useIndustryPrices(main: Ref<number[]>, apart: Ref<number[]> = ref([])) {
  const ids = computed(() => (apart.value.length ? [...new Set([...main.value, ...apart.value])] : main.value));
  const store = usePriceStore();
  onMounted(() => void store.ensure());

  const materialStats = shallowRef<Map<number, MarketStats>>(new Map());
  const productStats = shallowRef<Map<number, MarketStats>>(new Map());
  const loading = ref(false);
  const failed = ref(false);
  const progress = ref<{ done: number; total: number }>();
  let token = 0;
  const load = async () => {
    const mine = ++token;
    const list = [...new Set(main.value)];
    const extra = [...new Set(apart.value)];
    if (!store.ready || list.length + extra.length === 0) {
      loading.value = false;
      progress.value = undefined;
      return;
    }
    loading.value = true;
    progress.value = { done: 0, total: list.length };
    failed.value = false;
    const onProgress = (done: number, total: number) => {
      if (mine === token) progress.value = { done, total };
    };
    const batch = async (location: MarketLocation, typeIDs: number[], report?: typeof onProgress) =>
      typeIDs.length === 0
        ? new Map<number, MarketStats>()
        : getMarketStatsBatch(location, typeIDs, report).catch(() => {
            if (mine === token) failed.value = true;
            return new Map<number, MarketStats>();
          });
    const read = async (location: MarketLocation, report?: typeof onProgress) => {
      const [a, b] = await Promise.all([batch(location, list, report), batch(location, extra)]);
      return extra.length ? new Map([...a, ...b]) : a;
    };
    const { materials, products } = store.profile;
    const same = JSON.stringify(materials.location) === JSON.stringify(products.location);
    const first = read(materials.location, onProgress);
    const [a, b] = await Promise.all([first, same ? first : read(products.location)]);
    if (mine !== token) return;
    materialStats.value = a;
    productStats.value = b;
    loading.value = false;
    progress.value = undefined;
  };
  watch(
    () =>
      JSON.stringify([
        store.ready,
        [...ids.value].sort((a, b) => a - b),
        store.profile.materials.location,
        store.profile.products.location,
      ]),
    load,
    { immediate: true },
  );

  const materials = computed(() =>
    resolvePrices(ids.value, materialStats.value, store.profile.materials, store.profile.overrides, store.stored),
  );
  const products = computed(() =>
    resolvePrices(ids.value, productStats.value, store.profile.products, store.profile.overrides, store.stored),
  );
  /** 只看市场，不管手动和储存：存进价格表时用 */
  const marketOf = (side: 'materials' | 'products') =>
    priceValues(
      resolvePrices(ids.value, side === 'materials' ? materialStats.value : productStats.value, {
        ...store.profile[side],
        source: 'market',
      }),
    );
  return {
    items: { materials, products },
    prices: { materials: computed(() => priceValues(materials.value)), products: computed(() => priceValues(products.value)) },
    marketOf,
    /** 还没取完时“没有价格”不算数 */
    loading: computed(() => loading.value || !store.ready),
    failed,
    progress,
  };
}

export type IndustryPrices = ReturnType<typeof useIndustryPrices>;
