import { usePriceBasis } from '@/shared/market/usePriceBasis';
import { makeBasis, basisPrice } from '@/shared/market/priceBasis';
import { DEFAULT_PRICE_METHOD } from '@/shared/market/priceMethod';
import { shallowRef, computed, ref, watch, onBeforeUnmount, reactive } from 'vue';
import {
  type MarketStats,
  type ReferencePrice,
  getMarketStatsBatch,
  getReferencePrices,
} from '@/core/capabilities/prices';
import { hasListeners, emit } from '@/core/events/bus';
import { getType } from '@/core/sde';
import { buildPriceItems, type TypeVolume } from '@/modules/fitting/domain/priceItems';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';

export type FitPricingDeps = Pick<
  ReturnType<typeof useFitBase>,
  'typeName' | 'hasShip' | 'fit' | 'marketStore' | 'flash' | 'i18n'
>;

export function useFitPricing(deps: FitPricingDeps) {
  const { typeName, hasShip, fit, marketStore, flash, i18n } = deps;
  /** 估价口径；首次使用时沿用原来的取价方式（卖单） */
  const priceBasis = usePriceBasis('fitting-price-basis', makeBasis('sell', DEFAULT_PRICE_METHOD));

  /** 最近一次取到的原始价格；切换取价方式时只重算，不再请求 */
  const priceData = shallowRef<{
    items: { typeID: number; quantity: number }[];
    stats: Map<number, MarketStats>;
    references: Map<number, ReferencePrice>;
  }>();
  const priceRows = computed(() => {
    const data = priceData.value;
    if (!data) {
      return [];
    }
    return data.items.map((item) => {
      const market = basisPrice(data.stats.get(item.typeID), priceBasis.value);
      // 市场上没有卖单时退回 CCP 参考价
      const unit = market > 0 ? market : (data.references.get(item.typeID)?.averagePrice ?? 0);
      return { ...item, name: typeName(item.typeID), unit, total: unit * item.quantity };
    });
  });
  const priceTotal = computed(() => priceRows.value.reduce((sum, row) => sum + row.total, 0));
  const priceLoading = ref(false);
  let priceCacheKey = '';
  const PRICE_DELAY_MS = 400;

  /** 装备容量与弹药体积（弹药按装满计价）；查到后 priceItems 会重算 */
  const volumes = reactive(new Map<number, TypeVolume>());
  watch(
    () => fit.value.items.flatMap((item) => [item.type_id, item.charge?.type_id ?? 0]),
    async (ids) => {
      for (const id of new Set(ids)) {
        if (id && !volumes.has(id)) {
          const type = await getType(id).catch(() => undefined);
          volumes.set(id, { capacity: type?.capacity, volume: type?.volume });
        }
      }
    },
    { immediate: true },
  );

  const priceItems = computed(() => buildPriceItems(fit.value, hasShip.value, volumes));

  const priceKey = computed(
    () => `${JSON.stringify(marketStore.location)}:${JSON.stringify(priceItems.value)}`,
  );
  let priceToken = 0;

  const loadPrice = async () => {
    const key = priceKey.value;
    if (priceItems.value.length === 0) {
      priceToken++;
      priceData.value = undefined;
      priceCacheKey = '';
      priceLoading.value = false;
      return;
    }
    if (key === priceCacheKey && priceRows.value.length > 0) {
      return;
    }
    const token = ++priceToken;
    const items = priceItems.value;
    priceLoading.value = true;
    try {
      const ids = items.map((item) => item.typeID);
      const [stats, references] = await Promise.all([
        getMarketStatsBatch(marketStore.location, ids).catch(() => new Map<number, MarketStats>()),
        getReferencePrices().catch(() => new Map<number, ReferencePrice>()),
      ]);
      // 请求期间装配又变了，旧结果丢掉
      if (token !== priceToken) {
        return;
      }
      priceData.value = { items, stats, references };
      // 两个来源都没拿到价格时不缓存，下次打开估价时重试
      priceCacheKey = stats.size > 0 || references.size > 0 ? key : '';
    } finally {
      if (token === priceToken) {
        priceLoading.value = false;
      }
    }
  };

  /** 装配或市场地点变化后自动估价；连续修改只请求最后一次 */
  let priceTimer: ReturnType<typeof setTimeout> | undefined;
  watch(priceKey, () => {
    clearTimeout(priceTimer);
    priceTimer = setTimeout(() => void loadPrice(), PRICE_DELAY_MS);
  });
  onBeforeUnmount(() => clearTimeout(priceTimer));

  const copyMultibuy = async () => {
    if (priceRows.value.length === 0) {
      return;
    }
    const text = priceRows.value.map((row) => `${row.name} ${row.quantity}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      flash(i18n.t('fitting.window.multibuyCopied'));
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err));
    }
  };

  /** 估价模块被关掉时没有人处理这个事件，按钮就不显示 */
  const canAppraise = computed(() => hasListeners('items:appraise'));
  const openPriceAppraisal = () => {
    if (priceRows.value.length === 0) {
      return;
    }
    emit('items:appraise', {
      items: priceRows.value.map((row) => ({
        typeID: row.typeID,
        name: row.name,
        quantity: row.quantity,
      })),
    });
  };
  return {
    priceBasis,
    priceRows,
    priceTotal,
    priceLoading,
    loadPrice,
    copyMultibuy,
    canAppraise,
    openPriceAppraisal,
  };
}
