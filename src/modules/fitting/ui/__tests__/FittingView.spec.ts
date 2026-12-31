// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { NDropdown } from 'naive-ui';
import type { Fit } from '@eveshipfit/dogma-engine';
import i18n from '@/core/i18n';
import FittingView from '../FittingView.vue';
import ModuleBrowser from '@/modules/fitting/ui/ModuleBrowser.vue';
import StatsPanel from '@/modules/fitting/ui/StatsPanel.vue';
import FitDock from '@/modules/fitting/ui/FitDock.vue';
import { EsiRequestError } from '@/core/esi/authed';
import { SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE } from '@/core/esi/scopes';
import EsiFitList from '@/modules/fitting/ui/EsiFitList.vue';
import FitSaveAs from '@/modules/fitting/ui/FitSaveAs.vue';
import { useFittingStore } from '@/modules/fitting/store/FittingStore';

/** 界面层回归测试：引擎和 SDE 用桩，只看 FittingView 的行为 */

const engine = vi.hoisted(() => ({
  init: vi.fn<() => Promise<void>>(),
  calculate: vi.fn<(request: unknown) => Promise<unknown>>(),
  importFit: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/modules/fitting/domain/engine/client', () => ({ getEngineClient: () => engine }));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getSearchRowMap: async () => new Map(),
  getType: async () => undefined,
  getTypeDogma: async () => undefined,
  listTypeIdsByGroup: async () => [],
  loadFittingIndexRows: async () => [],
}));
const market = vi.hoisted(() => ({
  stats: vi.fn<(location: unknown, ids: number[]) => Promise<Map<number, unknown>>>(),
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStatsBatch: market.stats,
  getReferencePrices: async () => new Map(),
}));
vi.mock('@/modules/character/store/SkillStore', () => ({
  useSkillStore: () => ({ skills: {}, ensureSkillIDs: async () => undefined }),
}));

const api = vi.hoisted(() => ({
  listFittings: vi.fn(),
  createFitting: vi.fn(),
  deleteFitting: vi.fn(),
  replaceFitting: vi.fn(),
}));
vi.mock('@/core/esi/fittings', async (original) => ({
  ...(await original<typeof import('@/core/esi/fittings')>()),
  ...api,
}));
const tokens = reactive({
  characters: [] as { id: number; name: string; scopes: string[]; needsLogin: boolean }[],
});
vi.mock('@/core/sso/TokenStore', () => ({ useTokenStore: () => tokens }));

const RIFTER = 587;
const DOMINIX = 645;

const result = {
  stats: {
    slots: { high: 4, mid: 3, low: 3, rig: 3, turret: 3, launcher: 0, fighterTubes: 0 },
    drones: { bandwidth: 0, bandwidthUsed: 0, bayCapacity: 0, active: 0 },
    cpuUsed: 0,
    cpuOutput: 0,
    powerUsed: 0,
    powerOutput: 0,
    calibrationUsed: 0,
    calibration: 0,
  },
  violations: [],
  limits: {
    bandwidth: 0,
    maxDrones: 5,
    tubes: 0,
    droneBandwidth: {},
    squadronSize: {},
    classTubes: { light: 0, support: 0, heavy: 0 },
    fighterClass: {},
  },
};

const fitOf = (ship: number, items: Fit['items'] = []): Fit => ({ ship: { type_id: ship }, items });

const seedTabs = (fits: Fit[], extra: Record<string, unknown>[] = []) => {
  localStorage.setItem(
    'fitting-tabs-v1',
    JSON.stringify({
      activeTabId: 't0',
      tabs: fits.map((fit, index) => ({
        id: `t${index}`,
        name: `fit ${index}`,
        fit,
        history: { entries: [], index: 0 },
        activeDrones: {},
        activeFighters: {},
        boosterSideEffectIDs: {},
        ...extra[index],
      })),
    }),
  );
};

interface Stored {
  activeTabId: string;
  tabs: { id: string; name: string; fit: Fit; activeFighters: Record<number, number> }[];
}
const stored = (): Stored => JSON.parse(localStorage.getItem('fitting-tabs-v1')!) as Stored;

const open = async (url = '/fitting') => {
  window.history.replaceState({}, '', url);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/fitting', name: 'fitting', component: { template: '<div />' } },
      { path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } },
    ],
  });
  await router.push(url);
  await router.isReady();
  const pinia = createPinia();
  setActivePinia(pinia);
  const wrapper = mount(FittingView, {
    global: {
      plugins: [pinia, router, i18n],
      stubs: {
        ModuleBrowser: {
          name: 'ModuleBrowser',
          template: '<div><slot name="fits" query="" /></div>',
        },
        SlotRing: true,
        SlotList: true,
        FitListView: true,
        FitDock: true,
        FittingSettings: true,
        EsiFitList: true,
        FitSaveAs: true,
        StatsPanel: true,
        EveHtml: true,
      },
    },
  });
  await flushPromises();
  return { wrapper, router };
};

enableAutoUnmount(afterEach);

beforeEach(() => {
  localStorage.clear();
  tokens.characters = [];
  localStorage.setItem('locale', 'en-US');
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  engine.init.mockReset().mockResolvedValue(undefined);
  engine.calculate.mockReset().mockResolvedValue(result);
  engine.importFit.mockReset().mockResolvedValue({ fit: fitOf(DOMINIX), skipped: [] });
  market.stats
    .mockReset()
    .mockImplementation(
      async (_location, ids) => new Map(ids.map((id) => [id, { sell: { best: 1000 } }])),
    );
});

describe('分享链接 / 导入', () => {
  it('开新标签页，不覆盖当前装配，并从地址栏去掉 ?fit=', async () => {
    seedTabs([fitOf(RIFTER)]);
    const { router } = await open('/fitting?fit=esf1:abc');

    const { tabs, activeTabId } = stored();
    expect(tabs.map((tab) => tab.fit.ship.type_id)).toEqual([RIFTER, DOMINIX]);
    expect(activeTabId).toBe(tabs[1]!.id);
    expect(router.currentRoute.value.query.fit).toBeUndefined();
  });

  it('当前标签页是空的就直接用它', async () => {
    seedTabs([fitOf(0)]);
    await open('/fitting?fit=esf1:abc');
    expect(stored().tabs.map((tab) => tab.fit.ship.type_id)).toEqual([DOMINIX]);
  });

  it('标签页开满时什么都不改，链接保留', async () => {
    seedTabs(Array.from({ length: 8 }, () => fitOf(RIFTER)));
    const { router } = await open('/fitting?fit=esf1:abc');
    expect(stored().tabs.every((tab) => tab.fit.ship.type_id === RIFTER)).toBe(true);
    expect(router.currentRoute.value.query.fit).toBe('esf1:abc');
  });

  it('导入带发射中舰载机的装配：全部进机库，放出数量保留', async () => {
    engine.importFit.mockResolvedValue({
      skipped: [],
      fit: fitOf(DOMINIX, [
        { type_id: 10, slot: { type: 'fighter_bay' }, quantity: 18, state: 'offline' },
        { type_id: 10, slot: { type: 'fighter_tube', index: 0 }, quantity: 9, state: 'active' },
      ]),
    });
    await open('/fitting?fit=esf1:abc');
    const tab = stored().tabs.slice(-1)[0]!;
    expect(tab.fit.items).toEqual([
      { type_id: 10, slot: { type: 'fighter_bay' }, quantity: 27, state: 'offline' },
    ]);
    expect(tab.activeFighters).toEqual({ 10: 9 });
    expect(engine.calculate.mock.calls.slice(-1)[0]![0]).toMatchObject({
      fighters: [{ typeID: 10, count: 9 }],
    });
  });
});

describe('Ctrl+V 导入', () => {
  const paste = async (text: string, target: EventTarget = document.body) => {
    const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: { getData: () => text },
    });
    target.dispatchEvent(event);
    await flushPromises();
    return event.defaultPrevented;
  };
  const eft = '[Dominix, 粘贴]\n\nDamage Control II\n';

  it('页面任意位置粘贴直接导入', async () => {
    seedTabs([fitOf(RIFTER)]);
    const { wrapper } = await open();
    expect(await paste(eft)).toBe(true);
    wrapper.unmount();
    expect(stored().tabs.map((tab) => tab.fit.ship.type_id)).toEqual([RIFTER, DOMINIX]);
  });

  it('焦点在输入框里只是普通粘贴，不导入', async () => {
    seedTabs([fitOf(RIFTER)]);
    const { wrapper } = await open();
    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(await paste(eft, input)).toBe(false);
    expect(engine.importFit).not.toHaveBeenCalled();
    input.remove();
    wrapper.unmount();
  });
});

describe('标签页', () => {
  it('开满 8 个时选新船体不改当前装配', async () => {
    seedTabs(Array.from({ length: 8 }, () => fitOf(RIFTER)));
    const { wrapper } = await open();
    wrapper.findComponent(ModuleBrowser).vm.$emit('ship', DOMINIX);
    await flushPromises();
    wrapper.unmount();
    expect(stored().tabs).toHaveLength(8);
    expect(stored().tabs.every((tab) => tab.fit.ship.type_id === RIFTER)).toBe(true);
  });

  it('切换后按请求数量重算，不用上一艘船的限制裁剪', async () => {
    const drones: Fit['items'] = [
      { type_id: 2, slot: { type: 'drone_bay' }, quantity: 5, state: 'online' },
    ];
    // 第一艘船带宽 0：界面上放出数为 0
    engine.calculate.mockResolvedValue({
      ...result,
      limits: { ...result.limits, droneBandwidth: { 2: 25 } },
    });
    seedTabs([fitOf(RIFTER, drones), fitOf(DOMINIX, drones)], [{}, { activeDrones: { 2: 5 } }]);
    const { wrapper } = await open();
    engine.calculate.mockClear();
    // 第二次计算挂起，检查切换瞬间不显示上一艘船的数值
    engine.calculate.mockReturnValue(new Promise(() => undefined));
    await wrapper.findAll('.fw-tab-item')[1]!.trigger('click');
    await flushPromises();
    expect(engine.calculate.mock.calls.slice(-1)[0]![0]).toMatchObject({
      drones: [{ typeID: 2, count: 5 }],
    });
    expect(wrapper.findComponent(StatsPanel).exists()).toBe(false);
  });

  it('在另一个标签页保存不会覆盖别的已存装配', async () => {
    seedTabs([fitOf(RIFTER), fitOf(DOMINIX)]);
    const { wrapper } = await open();
    const save = () =>
      wrapper
        .findAll('.fw-actions button')
        .find((button) => button.text() === 'Save')!
        .trigger('click');
    await save();
    await wrapper.findAll('.fw-tab-item')[1]!.trigger('click');
    await save();
    expect(
      useFittingStore()
        .saved.map((entry) => entry.fit.ship.type_id)
        .sort(),
    ).toEqual([RIFTER, DOMINIX]);
  });
});

describe('快捷键', () => {
  it('装配名输入框里的 Ctrl+Z 交给浏览器，其它地方撤销装配', async () => {
    seedTabs([fitOf(RIFTER)]);
    const { wrapper } = await open();
    const press = (target: EventTarget) => {
      const event = new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(wrapper.find('input.fw-name').exists()).toBe(true);
    expect(press(input)).toBe(false);
    expect(press(document.body)).toBe(true);
    input.remove();
    wrapper.unmount();
  });
});

describe('计算条件', () => {
  it('不提供安全等级选项，按 0.0 计算，反应装甲默认自适应', async () => {
    seedTabs([fitOf(RIFTER)]);
    const { wrapper } = await open();
    expect(wrapper.find('.fw-security-select').exists()).toBe(false);
    expect(engine.calculate.mock.calls.slice(-1)[0]![0]).toMatchObject({
      environment: { security: 'null_sec', reactive_hardener: 'damage_profile' },
    });
  });

  it('增效剂副作用开关传给引擎并随标签页保存', async () => {
    seedTabs([
      fitOf(RIFTER, [{ type_id: 7, slot: { type: 'booster', index: 1 }, state: 'active' }]),
    ]);
    const { wrapper } = await open();
    await wrapper.findAll('.fw-bay').slice(-1)[0]!.trigger('click');
    wrapper.findComponent(FitDock).vm.$emit('action', {
      type: 'setBoosterSideEffect',
      typeID: 7,
      effectID: 2737,
      enabled: true,
    });
    await flushPromises();
    expect(engine.calculate.mock.calls.slice(-1)[0]![0]).toMatchObject({
      boosterEffects: [{ typeID: 7, effects: [2737] }],
    });
    wrapper.unmount();
    expect(stored().tabs[0]).toMatchObject({ boosterSideEffectIDs: { 7: [2737] } });
  });
});

describe('估价', () => {
  it('打开装配后不用悬停就显示价格，换装配后更新', async () => {
    vi.useFakeTimers();
    try {
      seedTabs([
        fitOf(RIFTER),
        fitOf(DOMINIX, [{ type_id: 7, slot: { type: 'cargo' }, quantity: 2, state: 'offline' }]),
      ]);
      const { wrapper } = await open();
      await vi.advanceTimersByTimeAsync(500);
      await flushPromises();
      expect(wrapper.find('.fw-price').text()).toContain('1.0K');
      await wrapper.findAll('.fw-tab-item')[1]!.trigger('click');
      await flushPromises();
      await vi.advanceTimersByTimeAsync(500);
      await flushPromises();
      expect(wrapper.find('.fw-price').text()).toContain('3.0K');
    } finally {
      vi.useRealTimers();
    }
  });

  it('估价按已保存的价格口径取价', async () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem('fitting-price-basis', 'sellFivePercent');
      market.stats.mockImplementation(
        async (_location, ids) =>
          new Map(ids.map((id) => [id, { sell: { best: 1000, percentile: 2000 } }])),
      );
      seedTabs([fitOf(RIFTER)]);
      const { wrapper } = await open();
      await vi.advanceTimersByTimeAsync(500);
      await flushPromises();
      expect(wrapper.find('.fw-price').text()).toContain('2.0K');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('角色的游戏内装配', () => {
  const item = (type_id: number, index: number): Fit['items'][number] => ({
    type_id,
    slot: { type: 'high', index },
    state: 'active',
  });
  const alpha = { fitting_id: 1, name: 'Alpha', description: 'd', ship_type_id: RIFTER, items: [] };
  const beta = { ...alpha, fitting_id: 2, name: 'Beta', ship_type_id: DOMINIX };
  type Wrapper = Awaited<ReturnType<typeof open>>['wrapper'];
  const list = (wrapper: Wrapper) => wrapper.getComponent(EsiFitList);
  const ids = (wrapper: Wrapper) =>
    list(wrapper)
      .props('sections')[0]!
      .list!.map((row) => row.fitting_id);
  const openRow = async (wrapper: Wrapper, fitting: typeof alpha) => {
    list(wrapper).vm.$emit('open', 7, fitting);
    await flushPromises();
  };
  const rename = (wrapper: Wrapper, name: string) => wrapper.get('.fw-name').setValue(name);
  const save = async (wrapper: Wrapper) => {
    await wrapper.get('.is-save').trigger('click');
    await flushPromises();
  };
  const tabNames = () => stored().tabs.map((tab) => tab.name);

  beforeEach(() => {
    tokens.characters = [
      {
        id: 7,
        name: 'Pilot',
        scopes: [SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE],
        needsLogin: false,
      },
    ];
    for (const mock of Object.values(api)) mock.mockReset();
    api.listFittings.mockResolvedValue([alpha, beta]);
    api.replaceFitting.mockImplementation(async (_id, _old, body) => ({
      created: { ...body, fitting_id: 10 },
    }));
    api.createFitting.mockImplementation(async (_id, body) => ({ ...body, fitting_id: 11 }));
    // 真的引擎在 Worker 里，参数必须能结构化克隆（界面传来的是响应式对象）
    engine.importFit.mockImplementation(async (...args: unknown[]) => {
      const { ship_type_id } = structuredClone(args[1]) as typeof alpha;
      return { fit: fitOf(ship_type_id, [item(484, 0)]), skipped: [] };
    });
    seedTabs([fitOf(0)]);
  });

  it('登录后自动读取；逐个点开没动过的装配不占新标签页，动过的留着', async () => {
    const { wrapper } = await open();
    expect(api.listFittings).toHaveBeenCalledTimes(1);
    expect(ids(wrapper)).toEqual([1, 2]);
    await openRow(wrapper, reactive(alpha));
    await openRow(wrapper, beta);
    expect(tabNames()).toEqual(['Beta']);
    await rename(wrapper, 'Beta 2');
    await openRow(wrapper, alpha);
    expect(tabNames()).toEqual(['Beta 2', 'Alpha']);
    expect(wrapper.findAll('.fw-tab-unsaved')).toHaveLength(1);
    // 再点 Beta 切回去，改动还在
    await openRow(wrapper, beta);
    expect(tabNames()).toEqual(['Beta 2', 'Alpha']);
    expect((wrapper.get('.fw-name').element as HTMLInputElement).value).toBe('Beta 2');
  });

  it('没有改动时保存不发请求；有改动时一步同步，编号和列表跟着换', async () => {
    const { wrapper } = await open();
    await openRow(wrapper, alpha);
    await save(wrapper);
    expect(api.replaceFitting).not.toHaveBeenCalled();
    await rename(wrapper, 'Alpha 2');
    await save(wrapper);
    expect(api.replaceFitting).toHaveBeenCalledWith(
      7,
      1,
      expect.objectContaining({ name: 'Alpha 2', description: 'd', ship_type_id: RIFTER }),
    );
    expect(ids(wrapper)).toEqual([2, 10]);
    expect(list(wrapper).props('link')).toMatchObject({ fittingId: 10, name: 'Alpha 2' });
    expect(wrapper.find('.fw-tab-unsaved').exists()).toBe(false);
    expect(useFittingStore().saved).toHaveLength(0);
    await save(wrapper);
    expect(api.replaceFitting).toHaveBeenCalledTimes(1);
  });

  it('保存期间又改了名称，算新的改动', async () => {
    let finish = () => {};
    api.replaceFitting.mockImplementation(
      (_id, _old, body) =>
        new Promise((resolve) => {
          finish = () => resolve({ created: { ...body, fitting_id: 10 } });
        }),
    );
    const { wrapper } = await open();
    await openRow(wrapper, alpha);
    await rename(wrapper, 'A');
    await save(wrapper);
    await rename(wrapper, 'AB');
    finish();
    await flushPromises();
    expect(tabNames()).toEqual(['AB']);
    expect(wrapper.find('.fw-tab-unsaved').exists()).toBe(true);
  });

  it('旧的没删掉时两份都留在列表里并说明；结果未知时不当作已保存', async () => {
    const { wrapper } = await open();
    await openRow(wrapper, alpha);
    await rename(wrapper, 'A');
    api.replaceFitting.mockRejectedValueOnce(new EsiRequestError('server', 'x', { status: 502 }));
    await save(wrapper);
    expect(wrapper.get('.fw-esi-notice').text()).toContain(
      i18n.global.t('fitting.character.unknown'),
    );
    expect(ids(wrapper)).toEqual([1, 2]);
    expect(wrapper.find('.fw-tab-unsaved').exists()).toBe(true);

    api.replaceFitting.mockImplementation(async (_id, _old, body) => ({
      created: { ...body, fitting_id: 10 },
      deleteError: new EsiRequestError('rateLimited', 'x', { retryAfterSeconds: 9 }),
    }));
    await save(wrapper);
    expect(wrapper.get('.fw-esi-notice').text()).toContain('Alpha');
    expect(ids(wrapper)).toEqual([1, 2, 10]);
    expect(list(wrapper).props('link')).toMatchObject({ fittingId: 10 });
  });

  it('有突变数值时先确认', async () => {
    engine.importFit.mockResolvedValue({
      fit: fitOf(RIFTER, [{ ...item(484, 0), mutation: { base: 1, attributes: {} } } as never]),
      skipped: [],
    });
    const { wrapper } = await open();
    await openRow(wrapper, alpha);
    await rename(wrapper, 'A');
    await save(wrapper);
    expect(api.replaceFitting).not.toHaveBeenCalled();
    (document.querySelector('.fw-question-ok') as HTMLElement).click();
    await flushPromises();
    expect(api.replaceFitting).toHaveBeenCalledTimes(1);
  });

  it('没有写权限时改为打开另存为；另存到角色后对应新的一份，另存到本地后不再对应', async () => {
    const { wrapper } = await open();
    const dialog = wrapper.getComponent(FitSaveAs);
    await openRow(wrapper, alpha);
    await rename(wrapper, 'A');
    tokens.characters[0]!.scopes = [SCOPE_FITTINGS_READ];
    await save(wrapper);
    expect(dialog.props('show')).toBe(true);
    expect(api.replaceFitting).not.toHaveBeenCalled();

    dialog.vm.$emit('save', { target: 7, name: 'Copy', description: '', overwrite: false });
    await flushPromises();
    expect(dialog.props('show')).toBe(false);
    expect(ids(wrapper)).toEqual([1, 2, 11]);
    expect(list(wrapper).props('link')).toMatchObject({ fittingId: 11 });
    expect(tabNames()).toEqual(['Copy']);

    dialog.vm.$emit('save', { target: 'local', name: 'Mine', description: '', overwrite: false });
    await flushPromises();
    expect(useFittingStore().saved.map((entry) => entry.name)).toEqual(['Mine']);
    expect(list(wrapper).props('link')).toBeUndefined();
  });

  it('覆盖原来那份时带上新的描述；描述太长时保存不发请求，也不截断', async () => {
    const { wrapper } = await open();
    const dialog = wrapper.getComponent(FitSaveAs);
    await openRow(wrapper, alpha);
    const form = { target: 7, name: 'Alpha', overwrite: true };
    dialog.vm.$emit('save', { ...form, description: 'x'.repeat(501) });
    await flushPromises();
    expect(api.replaceFitting).not.toHaveBeenCalled();
    expect(wrapper.get('.fw-esi-notice').text()).toContain('501');

    dialog.vm.$emit('save', { ...form, description: '<b>新的</b>' });
    await flushPromises();
    expect(api.createFitting).not.toHaveBeenCalled();
    expect(api.replaceFitting).toHaveBeenCalledWith(
      7,
      1,
      expect.objectContaining({ description: '<b>新的</b>' }),
    );
    expect(list(wrapper).props('link')).toMatchObject({
      fittingId: 10,
      description: '<b>新的</b>',
    });
  });

  it('删除和关闭有改动的标签页都要确认', async () => {
    const { wrapper } = await open();
    await openRow(wrapper, alpha);
    list(wrapper).vm.$emit('remove', 7, 1, 'Alpha');
    await flushPromises();
    expect(api.deleteFitting).not.toHaveBeenCalled();
    (document.querySelector('.fw-question-ok') as HTMLElement).click();
    await flushPromises();
    expect(api.deleteFitting).toHaveBeenCalledWith(7, 1);
    expect(ids(wrapper)).toEqual([2]);
    expect(list(wrapper).props('link')).toBeUndefined();

    await openRow(wrapper, beta);
    await rename(wrapper, 'B');
    const before = stored().tabs.length;
    await wrapper.get('.fw-tab-item.is-active .fw-tab-close').trigger('click');
    expect(stored().tabs).toHaveLength(before);
    (document.querySelector('.fw-question-ok') as HTMLElement).click();
    await flushPromises();
    expect(stored().tabs).toHaveLength(before - 1);
  });
});

describe('槽位组记号', () => {
  const twoHighs = () =>
    fitOf(RIFTER, [
      { slot: { type: 'high', index: 0 }, type_id: 484, state: 'online' },
      { slot: { type: 'high', index: 1 }, type_id: 484, state: 'online' },
    ] as Fit['items']);

  it('左键筛选这类槽位', async () => {
    seedTabs([twoHighs()]);
    const { wrapper } = await open();
    wrapper.findComponent({ name: 'SlotRing' }).vm.$emit('rack-filter', 'high');
    await flushPromises();
    expect(wrapper.findComponent({ name: 'ModuleBrowser' }).attributes('slot-filter')).toBe('high');
  });

  it('右键菜单对整组生效，算一步撤销', async () => {
    seedTabs([twoHighs()]);
    const { wrapper } = await open();
    const states = () => stored().tabs[0]!.fit.items.map((item) => item.state);
    wrapper
      .findComponent({ name: 'SlotRing' })
      .vm.$emit('rack-menu', 'high', { clientX: 1, clientY: 1 });
    await flushPromises();
    wrapper.findComponent(NDropdown).vm.$emit('select', 'state:offline');
    await flushPromises();
    expect(states()).toEqual(['offline', 'offline']);
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(states()).toEqual(['online', 'online']);
  });
});

describe('武器分组和悬停按钮', () => {
  const guns = () =>
    fitOf(RIFTER, [
      { slot: { type: 'high', index: 0 }, type_id: 484, state: 'online', weaponGroup: 1 },
      { slot: { type: 'high', index: 1 }, type_id: 484, state: 'online', weaponGroup: 1 },
      { slot: { type: 'high', index: 2 }, type_id: 484, state: 'online' },
    ] as Fit['items']);
  const ring = async () => {
    seedTabs([guns()]);
    const { wrapper } = await open();
    const vm = wrapper.findComponent({ name: 'SlotRing' }).vm;
    return vm;
  };
  const items = () => stored().tabs[0]!.fit.items;

  it('电源按钮对整组生效', async () => {
    (await ring()).$emit('power', 'high', 0);
    await flushPromises();
    expect(items().map((item) => item.state)).toEqual(['offline', 'offline', 'online']);
  });

  it('高槽记号的菜单里取消分组和全部分组', async () => {
    seedTabs([guns()]);
    const { wrapper } = await open();
    wrapper
      .findComponent({ name: 'SlotRing' })
      .vm.$emit('rack-menu', 'high', new MouseEvent('contextmenu'));
    await flushPromises();
    wrapper.findComponent(NDropdown).vm.$emit('select', 'ungroup-all');
    await flushPromises();
    expect(items().map((item) => (item as { weaponGroup?: number }).weaponGroup)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('卸下按钮整组卸下', async () => {
    (await ring()).$emit('unfit-slot', 'high', 1);
    await flushPromises();
    expect(items().map((item) => ('index' in item.slot ? item.slot.index : -1))).toEqual([2]);
  });
});
