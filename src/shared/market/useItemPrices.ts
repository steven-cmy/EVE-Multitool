import { computed, ref, watch, type Ref } from 'vue';
import { getMarketStatsBatch, type MarketLocation, type MarketStats } from '@/core/capabilities/prices';
import { useMarketStore } from '@/shared/market/MarketStore';
import { basisPrice, type PriceBasis } from '@/shared/market/priceBasis';

/**
 * 一批物品的价格：随地点 / 口径变化重取（门面有 5 分钟缓存与并发合并），取不到的不在 Map 里。
 * `at` 不给时用各工具共用的地点；市场页里的标签传市场页自己的地点。
 */
export function useItemPrices(ids: Ref<number[]>, basis: Ref<PriceBasis>, at?: () => MarketLocation) {
  const market = useMarketStore();
  const location = at ?? (() => market.location);
  const stats = ref<Map<number, MarketStats>>(new Map());
  const loading = ref(false);
  let token = 0;
  const load = async () => {
    const mine = ++token;
    const list = [...new Set(ids.value)];
    if (list.length === 0) {
      stats.value = new Map();
      return;
    }
    loading.value = true;
    try {
      const result = await getMarketStatsBatch(location(), list).catch(
        () => new Map<number, MarketStats>(),
      );
      if (mine === token) stats.value = result;
    } finally {
      if (mine === token) loading.value = false;
    }
  };
  watch([() => [...ids.value].sort().join(','), location], load, { immediate: true });
  const prices = computed(() => {
    const map = new Map<number, number>();
    for (const id of ids.value) {
      const value = basisPrice(stats.value.get(id), basis.value);
      if (value > 0) map.set(id, value);
    }
    return map;
  });
  return { prices, loading };
}
