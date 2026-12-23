// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { computeStats, type MarketOrder } from '@/core/capabilities/prices/stats';
import { useOrderPrefsStore } from '@/modules/market/store/OrderPrefsStore';
import TypeMarketAnalysis from '../TypeMarketAnalysis.vue';

const JITA = 60003760;
const order = (id: number, price: number, buy = false): MarketOrder => ({
  order_id: id,
  type_id: 34,
  is_buy_order: buy,
  price,
  volume_remain: 5,
  location_id: JITA,
});
const orders = [order(1, 90), order(2, 150), order(3, 80, true)];

vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStats: async () => computeStats(34, orders),
  getMarketOrders: async () => orders,
  getMarketHistory: async () => [],
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  listRegions: async () => [],
}));
vi.mock('@/core/backend/contracts', async (original) => ({
  ...(await original<typeof import('@/core/backend/contracts')>()),
  getContractOrders: async () => ({
    snapshotAt: 0,
    orders: [
      {
        contractId: 1, typeId: 34, regionId: 10000002, locationId: JITA, systemId: 30000142,
        price: 500, quantity: 10, unitPrice: 50, isCopy: false,
        issued: '2026-12-10T00:00:00Z', expires: '2026-12-30T00:00:00Z', dynamic: false,
      },
      {
        contractId: 2, typeId: 34, regionId: 10000002, locationId: JITA, systemId: 30000142,
        price: 10, quantity: 1, unitPrice: 10, isCopy: true, runs: 5, me: 1, te: 1,
        issued: '2026-12-10T00:00:00Z', expires: '2026-12-30T00:00:00Z', dynamic: false,
      },
    ],
    buyOrders: [
      {
        contractId: 3, typeId: 34, regionId: 10000002, locationId: JITA, systemId: 30000142,
        price: 610, quantity: 10, unitPrice: 61, isCopy: false,
        issued: '2026-12-10T00:00:00Z', expires: '2026-12-30T00:00:00Z', dynamic: false,
      },
    ],
  }),
}));

const type = { typeID: 34, marketGroupID: 1857, published: true, name: { en: 'Tritanium' } } as never;

const mountCard = async () => {
  const wrapper = mount(TypeMarketAnalysis, {
    props: { type },
    global: { plugins: [i18n], stubs: { MarketAnalysis: true, MarketSkeleton: true } },
  });
  await flushPromises();
  return wrapper;
};

describe('TypeMarketAnalysis 合同计入统计', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-US';
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('默认关：统计只用市场订单，没有「含合同」标记', async () => {
    const wrapper = await mountCard();
    expect(wrapper.find('.market-contracts').exists()).toBe(false);
    const sell = wrapper.findAll('.market-card')[0].text();
    expect(sell).toContain('90');
    expect(sell).not.toContain('50');
  });

  it('打开后：卖单一侧含出售合同（副本合同不计），买单一侧含收购合同，带标记；关掉后恢复', async () => {
    const store = useOrderPrefsStore();
    const wrapper = await mountCard();
    store.prefs.contractsInStats = true;
    await flushPromises();
    expect(wrapper.find('.market-contracts').text()).toContain('1 sale contracts');
    expect(wrapper.find('.market-contracts').text()).toContain('1 buy contracts');
    const [sell, buy] = wrapper.findAll('.market-card').map((card) => card.text());
    expect(sell).toContain('50');
    expect(sell).toMatch(/3/);
    expect(buy).toContain('80');
    // 买单数从 1 变 2，数量从 5 变 15
    expect(buy).toContain('15');
    store.prefs.contractsInStats = false;
    await flushPromises();
    expect(wrapper.find('.market-contracts').exists()).toBe(false);
    expect(wrapper.findAll('.market-card')[0].text()).not.toContain('50');
  });

  it('两个开关互相独立：关「显示合同」不影响「合同计入统计」', async () => {
    const store = useOrderPrefsStore();
    store.prefs.showContracts = false;
    store.prefs.contractsInStats = true;
    const wrapper = await mountCard();
    expect(wrapper.find('.market-contracts').exists()).toBe(true);
  });
});
