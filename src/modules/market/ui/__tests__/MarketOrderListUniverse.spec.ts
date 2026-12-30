// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import i18n from '@/core/i18n';
import type { UniverseOrders } from '@/core/capabilities/prices/source';
import { SCOPE_STRUCTURES } from '@/core/esi/scopes';
import MarketOrderList from '../MarketOrderList.vue';

const NAMED = 1_021_011_818_054;
const HIDDEN = 1_099_999_999_999;

const order = (id: number, location: number, over: object = {}) => ({
  order_id: id,
  type_id: 34,
  is_buy_order: false,
  price: id,
  volume_remain: 5,
  volume_total: 5,
  location_id: location,
  system_id: 30000144,
  duration: 90,
  issued: new Date().toISOString(),
  min_volume: 1,
  range: 'region',
  ...over,
});

let answer: UniverseOrders;
let regions: number[] = [];
/** 登录查询到的建筑名 */
let loginNames = new Map<number, string>();

vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getUniverseOrders: async () => answer,
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  listRegions: async () => regions.map((regionID) => ({ regionID, name: { en: 'R' } })),
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getSystemRow: async (id: number) => [id, 0, 0, 10000002, 0.9],
  systemRowName: () => 'Perimeter',
}));
vi.mock('@/core/esi/names', async (original) => ({
  ...(await original<typeof import('@/core/esi/names')>()),
  resolveStationNames: async () => new Map(),
  getCachedStationName: () => undefined,
  getCachedStructureName: () => undefined,
  resolveStructureName: async (_character: number, id: number) => loginNames.get(id),
}));
vi.mock('@/core/backend/contracts', async (original) => ({
  ...(await original<typeof import('@/core/backend/contracts')>()),
  getContractOrders: async () => ({ snapshotAt: 0, orders: [], buyOrders: [] }),
}));

let scopes: string[] = [];
vi.mock('@/core/sso/TokenStore', () => ({
  useTokenStore: () => ({
    activeCharacter: scopes.length ? { id: 1, name: 'Test', needsLogin: false, scopes } : undefined,
    hasScope: () => false,
  }),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/map/:inside(\\d+)?', name: 'map', component: { template: '<div />' } },
    { path: '/intel/:id', name: 'intel', component: { template: '<div />' } },
    {
      path: '/intel/corporation/:id',
      name: 'intel-corporation',
      component: { template: '<div />' },
    },
    { path: '/intel/alliance/:id', name: 'intel-alliance', component: { template: '<div />' } },
    { path: '/', component: { template: '<div />' } },
    { path: '/sso/login', name: 'sso-login', component: { template: '<div />' } },
  ],
});

const render = async () => {
  const wrapper = mount(MarketOrderList, {
    props: { typeId: 34, location: { regionId: 10000002 }, universe: 'all' as const },
    global: { plugins: [router, i18n] },
  });
  await flushPromises();
  return wrapper;
};

const base = (over: Partial<UniverseOrders> = {}): UniverseOrders => ({
  orders: [order(1, NAMED), order(2, HIDDEN, { snapshot: true })],
  mirroredRegions: [10000002],
  loadedRegions: [10000002],
  oldestFetchedAt: Date.now() - 2 * 60_000,
  snapshotRegions: [10000001, 10000060],
  snapshotOldestAt: Date.now() - 20 * 60_000,
  structureNames: { [String(NAMED)]: 'Perimeter - Public Name' },
  ...over,
});

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  i18n.global.locale.value = 'en-US';
  answer = base();
  regions = [];
  loginNames = new Map();
  scopes = [];
});

describe('全宇宙订单列表', () => {
  it('覆盖说明分实时和快照两段', async () => {
    const text = (await render()).text();
    expect(text).toContain('3 of 3 regions covered');
    expect(text).toContain('live: 1 regions (about 2 min ago)');
    expect(text).toContain('snapshot: 2 regions (about 20 min ago)');
  });

  it('抓取的星域都读到了：其余的写成没有公开订单，不写没覆盖', async () => {
    regions = [10000001, 10000002, 10000060, 10000061, 10000062];
    expect((await render()).text()).toContain(
      '3 regions have orders, the other 2 have no public orders',
    );
    // 有星域没读到时不能这么说
    answer = base({ mirroredRegions: [10000002, 10000061] });
    expect((await render()).text()).toContain('3 of 5 regions covered');
  });

  it('没有快照时只有实时那段', async () => {
    answer = base({ snapshotRegions: [], snapshotOldestAt: 0 });
    const text = (await render()).text();
    expect(text).toContain('live: 1 regions');
    expect(text).not.toContain('snapshot:');
  });

  it('只有快照订单带标记', async () => {
    const wrapper = await render();
    expect(wrapper.findAll('.order-snapshot-tag')).toHaveLength(1);
  });

  it('建筑名：登录查询优先，其次公开列表，最后是“玩家建筑 · 星系”', async () => {
    let text = (await render()).text();
    expect(text).toContain('Perimeter - Public Name');
    expect(text).toContain('Player structure · Perimeter');

    scopes = [SCOPE_STRUCTURES];
    loginNames = new Map([[NAMED, 'Perimeter - Login Name']]);
    text = (await render()).text();
    expect(text).toContain('Perimeter - Login Name');
    expect(text).not.toContain('Public Name');
    expect(text).toContain('Player structure · Perimeter');
  });
});
