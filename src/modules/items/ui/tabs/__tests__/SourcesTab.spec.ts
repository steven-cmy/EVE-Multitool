// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import naive from 'naive-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { probeBackend } from '@/core/backend';
import { resetLpCache } from '@/core/backend/loyalty';
import { getNpcSells } from '@/core/capabilities/prices';
import { currentTabKey, registerTypeTabs } from '@/core/modules/typeTabs';
import { getTypeTabFlags, type SdeType } from '@/core/sde';
import manifest from '@/modules/items/manifest';
import en from '@/modules/items/i18n/en-US.json';
import { type DungeonDropsFile, loadDungeonDrops } from '@/modules/items/domain/dungeonDrops';
import { loadMissionRewards } from '@/modules/items/domain/missionRewards';
import SourcesTab from '../SourcesTab.vue';

vi.mock('@/core/esi/entityNames', () => ({
  resolveEntityNames: async (ids: number[]) => new Map(ids.map((id) => [id, `Corp ${id}`])),
}));
vi.mock('@/shared/type/useTypeNames', () => ({
  useTypeNames: () => ({ nameOf: (id: number) => `Item ${id}` }),
}));
vi.mock('@/shared/location/useSystems', () => ({
  useSystems: () => ({
    systemName: (id: number) => `System ${id}`,
    securityOf: () => 0.5,
    regionOf: (id: number) => (id < 100 ? 1 : 2),
  }),
}));
vi.mock('@/core/sde/npcNames', async (original) => ({
  ...(await original<object>()),
  loadStationNames: async () => {},
  stationName: (id: number) => `Station ${id}`,
  npcEntityName: (id: number) => (id >= 500 && id < 600 ? `Faction ${id}` : undefined),
}));
vi.mock('@/core/sde/queries', async (original) => ({
  ...(await original<object>()),
  getGroup: async (id: number) => ({ groupID: id, categoryID: id }),
  listRegions: async () => [
    { regionID: 1, name: { en: 'Near' } },
    { regionID: 2, name: { en: 'Far' } },
  ],
}));
vi.mock('@/core/sde/relations', async (original) => ({
  ...(await original<object>()),
  getTypeTabFlags: vi.fn(),
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<object>()),
  getNpcSells: vi.fn(),
}));
vi.mock('@/modules/items/domain/missionRewards', async (original) => ({
  ...(await original<object>()),
  loadMissionRewards: vi.fn(),
}));
vi.mock('@/modules/items/domain/dungeonDrops', async (original) => ({
  ...(await original<object>()),
  loadDungeonDrops: vi.fn(),
}));

const def = manifest.typeTabs!.find((tab) => tab.key === 'sources')!;
const type = { typeID: 27339, groupID: 7 } as SdeType;
const skill = { typeID: 27339, groupID: 16, published: true } as SdeType;
const blueprint = { typeID: 27339, groupID: 9 } as SdeType;
const reply = (body: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 503,
  json: async () => body,
});
const flag = (npcTraded: boolean, missionReward: boolean, dungeonDrop = false) =>
  vi.mocked(getTypeTabFlags).mockResolvedValue({ npcTraded, missionReward, dungeonDrop } as never);
const sell = (location_id: number, system_id: number, price = 30_000) => ({
  is_buy_order: false,
  type_id: 27339,
  volume_remain: 1,
  location_id,
  system_id,
  price,
});
const sells = (...orders: ReturnType<typeof sell>[]) =>
  vi.mocked(getNpcSells).mockResolvedValue({ orders, oldestAt: 1_800_000_000_000 });

const goOnline = async () => {
  vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
  const meta = { name: 'eve-multitool', api: 'v1', modules: [{ id: 'market', enabled: true }] };
  return { probing: probeBackend(async () => reply(meta)) };
};
/** LP 商店：能换的物品清单和兑换条件 */
const lpStore = (typeIds: number[], offers: unknown[] = []) => {
  const mock = vi.fn(async () => reply({ pulledAt: 1_800_000_000_000, typeIds, offers }));
  vi.stubGlobal('fetch', mock);
  return mock;
};

beforeEach(() => flag(false, false));
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(getNpcSells).mockReset();
  vi.mocked(loadMissionRewards).mockReset();
  vi.mocked(loadDungeonDrops).mockReset();
  resetLpCache();
  await probeBackend();
});

const render = async (props: { type: SdeType } = { type }) => {
  const page = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/type/:typeid', name: 'types-showinfo', component: page },
      { path: '/intel/corporation/:id', name: 'intel-corporation', component: page },
      { path: '/dungeons/:id', name: 'dungeon', component: page },
      { path: '/agents/epic/:arc', name: 'agents-epic', component: page },
      { path: '/map/:inside?', name: 'map', component: page },
    ],
  });
  const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': en } });
  const wrapper = mount(SourcesTab, {
    props,
    global: { plugins: [naive, i18n, createPinia(), router] },
  });
  await flushPromises();
  await flushPromises();
  return wrapper;
};

describe('「获得来源」标签的显示条件', () => {
  it('三块都没有时不显示；没有后端时不发请求', async () => {
    const fetchMock = lpStore([27339]);
    flag(true, false);
    expect(await def.supported({ type })).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getNpcSells).not.toHaveBeenCalled();
    flag(false, true);
    expect(await def.supported({ type })).toBe(true);
  });

  it('LP：等后端探测结束，清单命中才显示，整个会话只取一次', async () => {
    const fetchMock = lpStore([27339]);
    const { probing } = await goOnline();
    const first = def.supported({ type });
    await probing;
    expect(await first).toBe(true);
    expect(await def.supported({ type: { typeID: 34 } as SdeType })).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('LP 清单读不到时不显示并记错误，下次再试', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi.fn(async () => reply({}, false));
    vi.stubGlobal('fetch', fetchMock);
    await (
      await goOnline()
    ).probing;
    expect(await def.supported({ type })).toBe(false);
    expect(log).toHaveBeenCalled();
    fetchMock.mockResolvedValue(reply({ pulledAt: 1, typeIds: [27339] }));
    expect(await def.supported({ type })).toBe(true);
  });

  it('NPC：不在买卖清单里的不去查卖单；在清单里但现在没有卖单的不显示', async () => {
    lpStore([]);
    await (
      await goOnline()
    ).probing;
    expect(await def.supported({ type })).toBe(false);
    expect(getNpcSells).not.toHaveBeenCalled();
    flag(true, false);
    sells();
    expect(await def.supported({ type })).toBe(false);
    sells(sell(1, 10));
    expect(await def.supported({ type })).toBe(true);
  });

  it('LP 标签的旧地址打开这个标签', () => {
    registerTypeTabs([def]);
    expect(currentTabKey('lpOffers')).toBe('sources');
    expect(currentTabKey('description')).toBe('description');
  });
});

describe('SourcesTab', () => {
  const blocks = (wrapper: Awaited<ReturnType<typeof render>>) =>
    wrapper.findAll('section').map((block) => block.attributes('data-test'));

  it('LP：合并军团，全部列出不收起，没有 AK 时不显示 AK 列；没有的块不显示', async () => {
    const offers = [1, 2, 3, 4, 5].map((corporationId) => ({
      offerId: 1,
      corporationId,
      quantity: 5000,
      lpCost: 5500,
      iskCost: 5_500_000,
      akCost: 0,
      requiredItems: [{ typeId: 2506, quantity: 5000 }],
    }));
    lpStore([27339], offers);
    await (
      await goOnline()
    ).probing;
    const wrapper = await render();
    expect(blocks(wrapper)).toEqual(['source-lp']);
    expect(wrapper.findAll('tbody tr')).toHaveLength(1);
    expect(wrapper.text()).toContain('Corp 3');
    expect(wrapper.text()).toContain('Corp 5');
    expect(wrapper.text()).not.toContain('+2');
    expect(wrapper.text()).toContain('Item 2506');
    expect(wrapper.findAll('th').map((th) => th.text())).not.toContain('AK');
    expect(wrapper.text()).not.toContain('BPC');
  });

  it('NPC：空间站少时直接展开，多时先收起，点星域展开', async () => {
    lpStore([]);
    await (
      await goOnline()
    ).probing;
    flag(true, false);
    sells(sell(1, 10), sell(2, 200, 20_000));
    const few = await render();
    expect(few.findAll('[data-test=npc-region]').map((row) => row.find('.name').text())).toEqual([
      'Far',
      'Near',
    ]);
    expect(few.text()).toContain('Station 1');
    expect(few.find('.stations a').attributes('href')).toContain('200');
    sells(...Array.from({ length: 11 }, (_, i) => sell(i + 1, 10)));
    const many = await render();
    expect(many.text()).not.toContain('Station 1');
    await many.find('[data-test=npc-region]').trigger('click');
    expect(many.text()).toContain('Station 11');
  });

  it('技能：NPC 在卖的最前面多一块远程购买，价格是 NPC 最低卖价加三成', async () => {
    lpStore([]);
    await (
      await goOnline()
    ).probing;
    flag(true, false);
    sells(sell(1, 10), sell(2, 200, 20_000));
    const wrapper = await render({ type: skill });
    expect(blocks(wrapper)).toEqual(['source-direct', 'source-npc']);
    expect(wrapper.find('[data-test=source-direct]').text()).toContain(en.types.sources.directHow);
    expect(wrapper.find('[data-test=direct-price]').text()).toMatch(
      /26000\.00.*20000\.00.*30% more/s,
    );
    expect(wrapper.find('[data-test=source-direct] a').attributes('href')).toContain(
      'Skillbook_Program_Seeded_Price',
    );
    sells();
    expect(blocks(await render({ type: skill }))).toEqual([]);
  });

  it('技能：卖单取不到时没有远程购买，也不说不能买；重试取到后出现', async () => {
    lpStore([]);
    await (
      await goOnline()
    ).probing;
    flag(true, false);
    vi.mocked(getNpcSells).mockRejectedValue(new Error('HTTP 503'));
    const wrapper = await render({ type: skill });
    expect(blocks(wrapper)).toEqual(['source-npc']);
    sells(sell(1, 10));
    await wrapper.find('[data-test=source-npc] button').trigger('click');
    await flushPromises();
    expect(blocks(wrapper)).toEqual(['source-direct', 'source-npc']);
  });

  it('任务：有副本的链接到那个任务，史诗任务链接到任务线，都没有的只写名字', async () => {
    flag(false, true);
    vi.mocked(loadMissionRewards).mockResolvedValue({
      names: [{ en: 'Two sides' }, { en: 'Plain' }, { en: 'Epic' }],
      arcs: [[40, { en: 'Penumbra' }]],
      missions: [
        [[0, 501, 1, 50, 3, 0, 0], [[27339, 1, 0, 0]]],
        [[0, 502, 1, 51, 4, 0, 0], [[27339, 1, 0, 0]]],
        [[1, 0, 0, 0, 0, 0, 0], [[27339, 2, 1, 11000]]],
        [[2, 503, 4, 0, 0, 0, 40], [[27339, 1, 0, 0]]],
      ],
    });
    const wrapper = await render();
    expect(blocks(wrapper)).toEqual(['source-mission']);
    const [sides, plain, epic] = wrapper.findAll('[data-test=mission]');
    expect(sides!.findAll('a').map((a) => [a.text(), a.attributes('href')])).toEqual([
      ['Faction 501 · Level 1', '/dungeons/50?mission=3'],
      ['Faction 502 · Level 1', '/dungeons/51?mission=4'],
    ]);
    expect(plain!.find('a').exists()).toBe(false);
    expect(plain!.text()).toContain('× 2');
    expect(plain!.text()).toContain('7 days 15 hours 20 minutes');
    expect(epic!.findAll('a').map((a) => a.attributes('href'))).toEqual([
      '/agents/epic/40',
      '/agents/epic/40',
    ]);
  });

  it('副本：链接到那一间，写谁掉的、固定还是可能；多于十个先收起', async () => {
    flag(false, false, true);
    const file: DungeonDropsFile = {
      names: Array.from({ length: 12 }, (_, i) => ({ en: `Site ${i}` })),
      pages: [['Page', 'https://wiki.example/Page']],
      npcs: { 5: { en: 'Five' }, 6: { en: 'Six' } },
      who: [[5, 6], 'Crate'],
      dungeons: [
        ...Array.from({ length: 12 }, (_, i) => [i + 1, i, 0, 501, 0, 0]),
        [99, 0, 0, 501, 0, 0],
        [50, 1, 0, 501, 4, 7],
      ] as DungeonDropsFile['dungeons'],
      spots: [
        ...Array.from({ length: 12 }, (_, i) => [i, 2, 0, 0, 0]),
        [12, -1, 1, 0, 1],
      ] as DungeonDropsFile['spots'],
      items: { 27339: [...Array(13).keys()] },
      kinds: [],
    };
    vi.mocked(loadDungeonDrops).mockResolvedValue(file);
    const wrapper = await render();
    expect(blocks(wrapper)).toEqual(['source-dungeon']);
    const rows = () => wrapper.findAll('[data-test=dungeon-drop]');
    expect(rows()).toHaveLength(10);
    const first = rows()[0]!;
    expect(first.text()).toContain('Five / Six');
    expect(first.text()).toContain('Crate');
    expect(first.text()).toContain(en.types.sources.maybe);
    expect(first.findAll('a').map((a) => a.attributes('href'))).toEqual([
      '/dungeons/1',
      'https://wiki.example/Page',
      '/dungeons/1?room=3',
      '/dungeons/1',
      '/dungeons/99',
    ]);
    await wrapper.get('[data-test=dungeon-more]').trigger('click');
    expect(rows()).toHaveLength(12);
  });

  it('一块取不到时有错误和重试，另外的照样显示', async () => {
    lpStore([]);
    await (
      await goOnline()
    ).probing;
    flag(true, true);
    vi.mocked(getNpcSells).mockRejectedValue(new Error('HTTP 503'));
    vi.mocked(loadMissionRewards).mockResolvedValue({
      names: [{ en: 'Plain' }],
      arcs: [],
      missions: [[[0, 0, 0, 0, 0, 0, 0], [[27339, 1, 0, 0]]]],
    });
    const wrapper = await render();
    expect(blocks(wrapper)).toEqual(['source-npc', 'source-mission']);
    expect(wrapper.text()).toContain('HTTP 503');
    expect(wrapper.text()).toContain('Plain');
    sells(sell(1, 10));
    await wrapper.find('[data-test=source-npc] button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Station 1');
  });

  it('蓝图：NPC 卖的标 BPO，LP 换的标 BPC，任务的不标', async () => {
    lpStore(
      [27339],
      [
        {
          offerId: 1,
          corporationId: 1,
          quantity: 1,
          lpCost: 1,
          iskCost: 1,
          akCost: 0,
          requiredItems: [],
        },
      ],
    );
    await (
      await goOnline()
    ).probing;
    flag(true, true);
    sells(sell(1, 10));
    vi.mocked(loadMissionRewards).mockResolvedValue({
      names: [{ en: 'Plain' }],
      arcs: [],
      missions: [[[0, 0, 0, 0, 0, 0, 0], [[27339, 1, 0, 0]]]],
    });
    const wrapper = await render({ type: blueprint });
    expect(blocks(wrapper)).toEqual(['source-npc', 'source-lp', 'source-mission']);
    expect(wrapper.find('[data-test=source-npc]').text()).toContain('BPO');
    expect(wrapper.find('[data-test=source-lp]').text()).toContain('BPC');
    const mission = wrapper.find('[data-test=source-mission]').text();
    expect(mission).not.toMatch(/BP[OC]/);
    expect(mission).toContain(en.types.sources.missionBlueprint);
  });
});
