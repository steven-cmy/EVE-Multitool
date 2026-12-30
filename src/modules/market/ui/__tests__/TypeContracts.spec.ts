// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import i18n from '@/core/i18n';
import type { ContractDetail, ContractItem, ContractMatch } from '@/core/backend/contracts';
import { on } from '@/core/events/bus';
import { SCOPE_OPEN_WINDOW } from '@/core/esi/scopes';
import { authPrompt } from '@/core/sso/authPrompt';
import TypeContracts from '../contracts/TypeContracts.vue';

const JITA = 60003760;
const AMARR = 60008494;

const byType = vi.fn();
const detail = vi.fn();
vi.mock('@/core/backend/contracts', async (original) => ({
  ...(await original<typeof import('@/core/backend/contracts')>()),
  getContractsByType: (...args: unknown[]) => byType(...args),
  getContractDetail: (...args: unknown[]) => detail(...args),
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  listRegions: async () => [{ regionID: 10000060, name: { en: 'Delve' } }],
  getSearchRowMap: async () =>
    new Map([
      [34, [34, 'Tritanium']],
      [35, [35, 'Pyerite']],
      [999, [999, 'Rifter Blueprint']],
    ]),
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getSystemRow: async (id: number) => [id, 0, 0, 10000002, 0.9],
  systemRowName: () => 'Jita',
}));
vi.mock('@/core/esi/names', async (original) => ({
  ...(await original<typeof import('@/core/esi/names')>()),
  resolveStationNames: async () => new Map(),
  getCachedStationName: (id: number) => (id === JITA ? 'Jita 4-4' : 'Amarr VIII'),
  fetchEntityNames: async () => [
    { id: 77, name: 'Some Pilot', category: 'character' },
    { id: 88, name: 'Some Corp', category: 'corporation' },
  ],
}));
const openContract = vi.fn(async () => 204);
vi.mock('@/core/esi/openWindow', async (original) => ({
  ...(await original<typeof import('@/core/esi/openWindow')>()),
  openContractWindow: (...args: unknown[]) => openContract(...(args as [])),
}));
const character = { id: 1, name: 'Test Pilot', needsLogin: false, scopes: [] as string[] };
vi.mock('@/core/sso/TokenStore', () => ({
  useTokenStore: () => ({
    activeCharacter: character,
    hasScope: (_id: number, scope: string) => character.scopes.includes(scope),
    getValidAccessToken: async () => 'token',
  }),
}));

const item = (over: Partial<ContractItem> = {}): ContractItem => ({
  typeId: 34,
  included: true,
  quantity: 10,
  isCopy: false,
  dynamic: false,
  ...over,
});
const terms = {
  contractId: 1,
  kind: 'sell' as const,
  regionId: 10000002,
  locationId: JITA,
  systemId: 30000142,
  price: 1000,
  reward: 0,
  buyout: 0,
  bids: 0,
  volume: 12.5,
  issuerId: 77,
  issuerCorporationId: 88,
  forCorporation: false,
  title: 'cheap stuff',
  issued: '2026-12-10T00:00:00Z',
  expires: '2999-12-24T00:00:00Z',
};
const match = (over: Partial<ContractMatch> = {}): ContractMatch => ({
  ...terms,
  typeCount: 1,
  items: [item()],
  ...over,
});
const contracts = [
  match(),
  match({ contractId: 2, typeCount: 3, price: 5 }),
  match({
    contractId: 3,
    kind: 'buy',
    price: 0,
    reward: 600,
    items: [item({ included: false, quantity: 3 })],
  }),
  match({
    contractId: 4,
    kind: 'trade',
    price: 0,
    typeCount: 2,
    locationId: AMARR,
    items: [item({ included: false })],
  }),
  match({
    contractId: 5,
    locationId: 1_040_000_000_001,
    systemId: 0,
    regionId: 10000060,
    price: 90,
  }),
];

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
    { path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } },
  ],
});

const mountTab = async () => {
  const wrapper = mount(TypeContracts, {
    props: { typeId: 34, location: { regionId: 10000002, stationId: JITA } },
    global: {
      plugins: [i18n, router],
      stubs: { teleport: true, transition: false },
    },
  });
  await flushPromises();
  return wrapper;
};
const rowsOf = (wrapper: Awaited<ReturnType<typeof mountTab>>) => wrapper.findAll('.contract-row');

beforeEach(() => {
  setActivePinia(createPinia());
  i18n.global.locale.value = 'en-US';
  character.scopes = [];
  openContract.mockClear();
  byType
    .mockReset()
    .mockResolvedValue({ typeId: 34, snapshotAt: 1000, contracts, structureNames: {} });
  detail.mockReset();
});

describe('合同标签', () => {
  it('列出所有类型、所有地点的合同，单价低的在前', async () => {
    const wrapper = await mountTab();
    // 单价 9、100、200，然后是没有单价的
    expect(rowsOf(wrapper).map((row) => row.find('.contract-kind').text())).toEqual([
      'Sale',
      'Sale',
      'Buying',
      'Sale',
      'Barter',
    ]);
    expect(rowsOf(wrapper)[0]!.text()).toContain('Delve');
    expect(rowsOf(wrapper)[3]!.text()).toContain('2 other item types');
    expect(rowsOf(wrapper)[4]!.text()).toContain('Requested');
  });

  it('可以只看某一类，或只看所选地点', async () => {
    const wrapper = await mountTab();
    await wrapper.find('input[type="radio"][value="buy"]').setValue(true);
    expect(rowsOf(wrapper)).toHaveLength(1);
    await wrapper.find('input[type="radio"][value="all"]').setValue(true);
    await wrapper.find('.n-checkbox').trigger('click');
    expect(rowsOf(wrapper)).toHaveLength(3);
  });

  it('取不到数据时说明原因，不当成没有合同', async () => {
    byType.mockResolvedValue(undefined);
    const wrapper = await mountTab();
    expect(wrapper.text()).toContain('Contract data is not available');
    expect(wrapper.text()).not.toContain('No matching public contracts');
  });

  it('点一行显示详情，并能在游戏里打开', async () => {
    detail.mockResolvedValue({
      ...terms,
      kind: 'trade',
      reward: 0,
      forCorporation: true,
      snapshotAt: 1000,
      structureNames: {},
      items: [
        item(),
        item({ typeId: 999, isCopy: true, quantity: 1, runs: 10, me: 8, te: 16 }),
        item({ typeId: 35, included: false, quantity: 4 }),
      ],
    } satisfies ContractDetail);
    const wrapper = await mountTab();
    await rowsOf(wrapper)[1]!.trigger('click');
    await flushPromises();
    expect(detail).toHaveBeenCalledWith(1);
    const text = wrapper.text();
    expect(text).toContain('Item exchange · Barter');
    expect(text).toContain('cheap stuff');
    expect(text).toContain('Some Pilot, on behalf of Some Corp');
    expect(text).toContain('You will pay');
    expect(text).toContain('Copy · 10 runs · ME 8 / TE 16');
    const lists = wrapper.findAll('.contract-items');
    expect(lists.map((list) => list.findAll('li').length)).toEqual([2, 1]);
    expect(lists[0]!.findAll('li')[0]!.classes()).toContain('is-current');

    // 发布人和军团链接到情报，地点链接到星系内地图
    const hrefs = wrapper.findAll('.contract-fields a').map((link) => link.attributes('href'));
    expect(hrefs).toEqual([
      '/intel/77',
      '/intel/corporation/88',
      `/map/30000142?select=${JITA}`,
    ]);

    // 两侧分开估；蓝图副本带流程数和效率
    const sent: unknown[] = [];
    const off = on('items:appraise', ({ items }) => sent.push(items));
    await flushPromises();
    await wrapper.find('[data-test="appraise-get"]').trigger('click');
    await wrapper.find('[data-test="appraise-give"]').trigger('click');
    off();
    expect(sent).toEqual([
      [
        { typeID: 34, name: 'Tritanium', quantity: 10 },
        { typeID: 999, name: 'Rifter Blueprint', quantity: 1, copy: { runs: 10, me: 8, te: 16 } },
      ],
      [{ typeID: 35, name: 'Pyerite', quantity: 4 }],
    ]);

    const button = wrapper.findAll('button').find((el) => el.text() === 'Open in game')!;
    await button.trigger('click');
    await flushPromises();
    expect(openContract).not.toHaveBeenCalled();
    expect(authPrompt.value).toMatchObject({ scopes: [SCOPE_OPEN_WINDOW] });
    character.scopes = [SCOPE_OPEN_WINDOW];
    await button.trigger('click');
    await flushPromises();
    expect(openContract).toHaveBeenCalledWith('token', 1);
  });

  it('快照里已经没有的合同：说明它可能已被接受', async () => {
    detail.mockResolvedValue('gone');
    const wrapper = await mountTab();
    await rowsOf(wrapper)[0]!.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('not in the latest snapshot');
  });
});
