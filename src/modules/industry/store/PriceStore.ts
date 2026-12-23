import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { basisMethod, basisSide, parsePriceBasis } from '@/shared/market/priceBasis';
import { useMarketStore } from '@/shared/market/MarketStore';
import { defaultPrice } from '@/modules/industry/domain/plan/profiles';
import type { PriceProfile, PriceSide } from '@/modules/industry/domain/plan/types';
import { isUntouched, parsePriceTable } from '@/modules/industry/domain/prices';
import { DEFAULT_INDUSTRY_SETUP, industrySetup } from '@/modules/industry/domain/setup';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';

export const STORED_PRICES_KEY = 'industry-stored-prices-v1';
const SHARED_FLAG = 'industry-prices-shared-v1';
const SHARED_FEES_FLAG = 'industry-fees-shared-v1';
const INDUSTRY_PARAMS_KEY = 'industry-params';

const readJson = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

/**
 * 工业页和生产计划共用的价格设置：就是计划正在用的那份价格档案（地点、买卖单、手动价格），
 * 加上一张用户自己存的价格表。
 */
export const usePriceStore = defineStore('IndustryPriceStore', () => {
  const profiles = useProfileStore();
  const plan = usePlanStore();
  const profile = computed<PriceProfile>(
    () => profiles.prices.find((entry) => entry.id === plan.state.priceId) ?? profiles.prices[0] ?? defaultPrice(),
  );
  const ready = computed(() => profiles.ready && plan.ready);

  // 连续修改时排队写：后一次要在前一次写完的结果上改，否则会互相覆盖
  let queue: Promise<unknown> = Promise.resolve();
  const update = (change: (current: PriceProfile) => PriceProfile) => {
    const next = queue.then(() => profiles.upsert('price', change(profile.value)));
    queue = next.catch(() => undefined);
    return next;
  };

  const setSide = (key: 'materials' | 'products', side: PriceSide) =>
    update((current) => ({ ...current, [key]: { ...current[key], ...side } }));
  const setManual = (typeID: number, value: number | undefined) =>
    update((current) => {
      const overrides = { ...current.overrides };
      if (value !== undefined && value > 0) overrides[typeID] = value;
      else delete overrides[typeID];
      return { ...current, overrides };
    });
  const clearManual = () => update((current) => ({ ...current, overrides: {} }));

  const stored = ref<Record<number, number>>(parsePriceTable(readJson(STORED_PRICES_KEY)));
  watch(stored, (value) => {
    try {
      localStorage.setItem(STORED_PRICES_KEY, JSON.stringify(value));
    } catch {
      // 存不下就只在这次打开期间有效
    }
  });
  const store = (table: Readonly<Record<number, number>>) => {
    stored.value = { ...stored.value, ...parsePriceTable(table) };
  };
  const removeStored = (typeID: number) => {
    const next = { ...stored.value };
    delete next[typeID];
    stored.value = next;
  };
  const clearStored = () => {
    stored.value = {};
  };

  /** 工业页以前有自己的一份地点和买卖单；计划的价格没改过时，第一次把它搬过来 */
  const old = (readJson(INDUSTRY_PARAMS_KEY) ?? {}) as { materialBasis?: unknown; productBasis?: unknown };
  const adoptIndustryPage = async () => {
    if (localStorage.getItem(SHARED_FLAG)) return;
    localStorage.setItem(SHARED_FLAG, '1');
    if (!isUntouched(profile.value, defaultPrice())) return;
    const sideOf = (raw: unknown): PriceSide => {
      const basis = parsePriceBasis(raw, 'sellBest');
      return { location: { ...useMarketStore().location }, side: basisSide(basis), method: basisMethod(basis) };
    };
    await update((current) => ({
      ...current,
      materials: { ...current.materials, ...sideOf(old.materialBasis) },
      products: { ...current.products, ...sideOf(old.productBasis) },
    }));
  };

  /** 工业页以前手填的销售税和中介费：改过默认值、计划里也没填过的，搬过来一次 */
  const adoptFees = async () => {
    if (localStorage.getItem(SHARED_FEES_FLAG)) return;
    localStorage.setItem(SHARED_FEES_FLAG, '1');
    const { salesTaxPercent, brokerPercent } = industrySetup();
    const salesTax = salesTaxPercent === DEFAULT_INDUSTRY_SETUP.salesTaxPercent ? undefined : salesTaxPercent / 100;
    const brokerFee = brokerPercent === DEFAULT_INDUSTRY_SETUP.brokerPercent ? undefined : brokerPercent / 100;
    if (salesTax === undefined && brokerFee === undefined) return;
    await update((current) => ({ ...current, products: { ...current.products, salesTax: current.products.salesTax ?? salesTax, brokerFee: current.products.brokerFee ?? brokerFee } }));
  };

  let loading: Promise<void> | undefined;
  const ensure = () => {
    loading ??= (async () => {
      if (!plan.ready) await plan.load();
      await adoptIndustryPage().catch(() => undefined);
      await adoptFees().catch(() => undefined);
    })();
    return loading;
  };

  return { profile, ready, stored, ensure, update, setSide, setManual, clearManual, store, removeStored, clearStored };
});
