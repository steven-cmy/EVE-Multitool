// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import i18n from '@/core/i18n';
import { SCOPE_OPEN_WINDOW } from '@/core/esi/scopes';
import { OpenWindowError } from '@/core/esi/openWindow';
import { useOrderPrefsStore } from '@/modules/market/store/OrderPrefsStore';
import MarketOrderList from '../MarketOrderList.vue';

const JITA = 60003760;

const regular = (id: number, price: number) => ({
  order_id: id,
  type_id: 34,
  is_buy_order: false,
  price,
  volume_remain: 5,
  volume_total: 5,
  location_id: JITA,
  system_id: 30000142,
  duration: 90,
  issued: new Date().toISOString(),
  min_volume: 1,
  range: 'region',
});

const buy = { ...regular(3, 80), is_buy_order: true };

const getMarketOrders = vi.fn(async () => [regular(1, 90), regular(2, 150), buy]);
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketOrders: () => getMarketOrders(),
  getHubOrders: async () => [],
  getUniverseOrders: async () => ({ orders: [], mirroredRegions: [], loadedRegions: [], oldestFetchedAt: 0 }),
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  listRegions: async () => [],
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getSystemRow: async (id: number) => [id, 0, 0, 10000002, 0.9],
  systemRowName: () => 'Jita',
}));
vi.mock('@/core/esi/names', async (original) => ({
  ...(await original<typeof import('@/core/esi/names')>()),
  resolveStationNames: async () => new Map([[JITA, 'Jita IV - Moon 4']]),
  getCachedStationName: () => 'Jita IV - Moon 4',
  getCachedStructureName: () => undefined,
}));
vi.mock('@/core/esi/structureMarket', async (original) => ({
  ...(await original<typeof import('@/core/esi/structureMarket')>()),
  getStructureOrders: async () => undefined,
}));

const contractOrders = vi.fn();
vi.mock('@/core/backend/contracts', async (original) => ({
  ...(await original<typeof import('@/core/backend/contracts')>()),
  getContractOrders: (...args: unknown[]) => contractOrders(...args),
}));

const openContract = vi.fn();
vi.mock('@/core/esi/openWindow', async (original) => ({
  ...(await original<typeof import('@/core/esi/openWindow')>()),
  openContractWindow: (...args: unknown[]) => openContract(...args),
}));

const character = {
  id: 1,
  name: 'Test Pilot',
  needsLogin: false,
  scopes: [] as string[],
};
const tokens = {
  activeCharacter: character as typeof character | undefined,
  hasScope: (_id: number, scope: string) => character.scopes.includes(scope),
  getValidAccessToken: vi.fn(async () => 'token'),
};
vi.mock('@/core/sso/TokenStore', () => ({ useTokenStore: () => tokens }));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: { template: '<div />' } },
    { path: '/map/system/:id', name: 'system-map', component: { template: '<div />' } },
  ],
});

const snapshotAt = Date.UTC(2026, 11, 18, 14, 31);
const answer = (orders: object[], buyOrders: object[] = []) => ({ snapshotAt, orders, buyOrders });
const listing = (over: object) => ({
  contractId: 238379923,
  typeId: 34,
  regionId: 10000002,
  locationId: JITA,
  systemId: 30000142,
  price: 1100,
  quantity: 10,
  unitPrice: 110,
  isCopy: false,
  issued: '2026-12-10T00:00:00Z',
  expires: '2026-12-30T00:00:00Z',
  dynamic: false,
  ...over,
});

const mountList = async () => {
  const wrapper = mount(MarketOrderList, {
    props: {
      typeId: 34,
      location: { regionId: 10000002, stationId: JITA },
    },
    global: {
      plugins: [i18n, router],
      stubs: { SSOLogin: { template: '<div class="sso-stub" />' }, StructureMarketControl: true },
    },
  });
  await flushPromises();
  await vi.waitFor(() => expect(wrapper.find('.order-table').exists()).toBe(true));
  await flushPromises();
  return wrapper;
};

const sellPrices = (wrapper: ReturnType<typeof mount>) =>
  wrapper
    .findAll('.order-side')[0]!
    .findAll('tbody tr')
    .map((row) => row.find('.order-price').text().replace(/\s/g, ''));

beforeEach(() => {
  i18n.global.locale.value = 'en-US';
  setActivePinia(createPinia());
  localStorage.clear();
  character.scopes = [];
  tokens.activeCharacter = character;
  tokens.getValidAccessToken.mockClear();
  getMarketOrders.mockClear();
  contractOrders.mockReset();
  contractOrders.mockResolvedValue(answer([listing({})]));
  openContract.mockReset();
  openContract.mockResolvedValue(204);
});

describe('订单列表：公开合同', () => {
  it('收购合同并进买单，按报酬单价排序；同一个开关控制两侧', async () => {
    contractOrders.mockResolvedValue(
      answer([listing({})], [listing({ contractId: 7, price: 850, quantity: 10, unitPrice: 85 })]),
    );
    const store = useOrderPrefsStore();
    const wrapper = await mountList();
    await vi.waitFor(() => expect(wrapper.findAll('.order-contract-tag')).toHaveLength(2));
    const buyRows = () => wrapper.findAll('.order-side')[1]!.findAll('tbody tr');
    // 85（合同）排在 80（普通）前面：买单价高在上
    expect(buyRows().map((row) => row.find('.order-contract-tag').exists())).toEqual([true, false]);
    expect(buyRows()[0]!.find('.order-contract-tag').attributes('title')).toContain(
      'deliver the full quantity',
    );
    character.scopes = [SCOPE_OPEN_WINDOW];
    await buyRows()[0]!.find('.order-contract-open').trigger('click');
    await flushPromises();
    expect(openContract).toHaveBeenCalledWith('token', 7);

    store.prefs.showContracts = false;
    await flushPromises();
    expect(wrapper.find('.order-contract-tag').exists()).toBe(false);
    expect(buyRows()).toHaveLength(1);
  });

  it('合同与普通卖单按同一价格排序，带合同徽标；没有收购合同时买单不变', async () => {
    contractOrders.mockResolvedValue(
      answer([
        listing({}),
        listing({
          contractId: 99,
          isCopy: true,
          runs: 10,
          me: 8,
          te: 16,
          quantity: 1,
          price: 120,
          unitPrice: 120,
        }),
      ]),
    );
    const wrapper = await mountList();
    await vi.waitFor(() => expect(wrapper.findAll('.order-contract-tag')).toHaveLength(2));
    const sell = wrapper.findAll('.order-side')[0]!;
    // 90（普通）→ 110（合同）→ 120（副本合同）→ 150（普通）
    const rows = sell.findAll('tbody tr');
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.find('.order-contract-tag').exists())).toEqual([false, true, true, false]);
    expect(sell.text()).toContain('Contract');
    expect(sell.text()).toContain('Copy · 10 runs · ME 8 / TE 16');
    expect(rows[1]!.find('.order-contract-tag').attributes('title')).toContain('buy it whole');
    // 合同信息和地点在同一行里；截断的文字悬停可看全文
    expect(rows[1]!.find('.order-loc .order-contract-open').attributes('title')).toBeTruthy();
    const copy = rows.map((row) => row.find('.order-loc .order-contract-copy')).find((el) => el.exists())!;
    expect(copy.attributes('title')).toBe(copy.text());
    expect(contractOrders).toHaveBeenCalledWith(34, 10000002);
    const buySide = wrapper.findAll('.order-side')[1]!;
    expect(buySide.find('.order-contract-tag').exists()).toBe(false);
  });

  it('「显示合同」关闭后不显示，也不请求；重新打开再取', async () => {
    const store = useOrderPrefsStore();
    store.prefs.showContracts = false;
    const wrapper = await mountList();
    expect(wrapper.find('.order-contract-tag').exists()).toBe(false);
    expect(contractOrders).not.toHaveBeenCalled();
    store.prefs.showContracts = true;
    await vi.waitFor(() => expect(wrapper.find('.order-contract-tag').exists()).toBe(true));
    expect(contractOrders).toHaveBeenCalledTimes(1);
  });

  it('合同取不到（后端不在线）时订单照常显示', async () => {
    contractOrders.mockResolvedValue({ snapshotAt: 0, orders: [], buyOrders: [] });
    const wrapper = await mountList();
    expect(sellPrices(wrapper)).toHaveLength(2);
    expect(wrapper.find('.order-contract-tag').exists()).toBe(false);
  });

  it('没授权打开窗口：先提示并给登录入口，不调用接口；授权后才调用', async () => {
    const wrapper = await mountList();
    await vi.waitFor(() => expect(wrapper.find('.order-contract-open').exists()).toBe(true));
    await wrapper.find('.order-contract-open').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('needs one extra permission');
    expect(wrapper.find('.sso-stub').exists()).toBe(true);
    expect(openContract).not.toHaveBeenCalled();

    character.scopes = [SCOPE_OPEN_WINDOW];
    await wrapper.find('.order-contract-open').trigger('click');
    await flushPromises();
    expect(openContract).toHaveBeenCalledWith('token', 238379923);
    expect(wrapper.text()).toContain('Asked the game client of Test Pilot to open contract 238379923');
    expect(wrapper.find('.sso-stub').exists()).toBe(false);
  });

  it('接口失败按返回码归类说明：403 要求重新授权，429 提示限速', async () => {
    character.scopes = [SCOPE_OPEN_WINDOW];
    const wrapper = await mountList();
    await vi.waitFor(() => expect(wrapper.find('.order-contract-open').exists()).toBe(true));

    openContract.mockRejectedValueOnce(new OpenWindowError(403));
    await wrapper.find('.order-contract-open').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('The game refused (403)');
    expect(wrapper.find('.sso-stub').exists()).toBe(true);

    openContract.mockRejectedValueOnce(new OpenWindowError(429));
    await wrapper.find('.order-contract-open').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('rate limited (429)');
  });
});
