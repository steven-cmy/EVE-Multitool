// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import type { UniverseHistory } from '@/core/capabilities/prices';
import { computeStats } from '@/core/capabilities/prices/stats';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import TypeMarketPanel from '../TypeMarketPanel.vue';

const THE_FORGE = 10000002;
const getStats = vi.fn<(...args: unknown[]) => Promise<ReturnType<typeof computeStats>>>(async () => computeStats(34, []));
const getHistory = vi.fn<(...args: unknown[]) => Promise<never[]>>(async () => []);
const getUniverse = vi.fn<(...args: unknown[]) => Promise<UniverseHistory | undefined>>(async () => undefined);
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStats: (...args: unknown[]) => getStats(...args),
  getMarketHistory: (...args: unknown[]) => getHistory(...args),
  getUniverseHistory: (...args: unknown[]) => getUniverse(...args),
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  listRegions: async () => [{ regionID: THE_FORGE, name: { en: 'The Forge' } }],
}));

const type = { typeID: 34, marketGroupID: 1857, published: true, name: { en: 'Tritanium' } } as never;

/** 图表是异步组件，自动替身没有 props；用它看传进去的历史 */
const ChartStub = { name: 'ChartStub', props: ['universeHistory', 'history'], template: '<div />' };

const mountPanel = async () => {
  const wrapper = mount(TypeMarketPanel, {
    props: { type },
    global: {
      plugins: [i18n],
      stubs: { MarketOrderList: true, TypeContracts: true, MarketAnalysis: ChartStub, MarketSkeleton: true },
    },
  });
  await flushPromises();
  return wrapper;
};
type Panel = Awaited<ReturnType<typeof mountPanel>>;
const labels = (wrapper: Panel) => wrapper.findAll('.n-tabs-tab').map((tab) => tab.text());
const activeTab = (wrapper: Panel) => wrapper.find('.n-tabs-tab--active').text();
const openTab = async (wrapper: Panel, label: string) => {
  await wrapper.findAll('.n-tabs-tab').find((tab) => tab.text() === label)!.trigger('click');
  await flushPromises();
};

describe('TypeMarketPanel 的标签不随粒度消失', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-US';
    localStorage.clear();
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  it('正在看分析或合同时切到全宇宙：标签都在，仍停在原来的标签', async () => {
    const wrapper = await mountPanel();
    const all = labels(wrapper);
    expect(all).toHaveLength(3);
    for (const label of [all[2]!, all[1]!]) {
      useMarketPageStore().setMode('hub');
      await openTab(wrapper, label);
      useMarketPageStore().setMode('universe');
      await flushPromises();
      expect(labels(wrapper)).toEqual(all);
      expect(activeTab(wrapper)).toBe(label);
    }
  });

  it('刷新后恢复成全宇宙、取不到合并历史：分析标签在，按所选星系的星域取数并写明原因', async () => {
    useMarketPageStore().setMode('universe');
    await flushPromises();
    setActivePinia(createPinia());
    expect(useMarketPageStore().mode).toBe('universe');

    const wrapper = await mountPanel();
    const all = labels(wrapper);
    expect(all).toHaveLength(3);
    await openTab(wrapper, all[2]!);
    expect(getStats).toHaveBeenLastCalledWith({ regionId: THE_FORGE }, 34);
    expect(getHistory).toHaveBeenLastCalledWith(THE_FORGE, 34);
    expect(wrapper.find('.market-scope').text()).toContain('The Forge');
  });

  const entry = { date: '2026-12-20', average: 3.55, highest: 5.55, lowest: 1.56, volume: 10, orderCount: 2 };
  const openUniverseAnalysis = async (universe: UniverseHistory) => {
    getUniverse.mockResolvedValueOnce(universe);
    useMarketPageStore().setMode('universe');
    const wrapper = await mountPanel();
    await openTab(wrapper, labels(wrapper)[2]!);
    return wrapper;
  };

  it('有合并历史：图表用所有星域合并的数据，不再向单个星域要历史，订单统计仍是所选星域', async () => {
    const wrapper = await openUniverseAnalysis({ complete: true, from: '2025-12-21', to: '2026-12-20', entries: [entry] });
    expect(getUniverse).toHaveBeenCalledWith(34);
    expect(getHistory).not.toHaveBeenCalled();
    expect(getStats).toHaveBeenLastCalledWith({ regionId: THE_FORGE }, 34);
    const chart = wrapper.findComponent(ChartStub);
    expect(chart.props('universeHistory')).toBe(true);
    expect(chart.props('history')).toEqual([entry]);
    const note = wrapper.find('.market-scope').text();
    expect(note).toContain('2025-12-21');
    expect(note).toContain('The Forge');
  });

  it('后端还在回填：退回所选星域，说明已覆盖的日期范围', async () => {
    const wrapper = await openUniverseAnalysis({ complete: false, from: '2026-12-01', to: '2026-12-20', entries: [entry] });
    expect(getHistory).toHaveBeenLastCalledWith(THE_FORGE, 34);
    const chart = wrapper.findComponent(ChartStub);
    expect(chart.props('universeHistory')).toBe(false);
    const note = wrapper.find('.market-scope').text();
    expect(note).toContain('2026-12-01');
    expect(note).toContain('2026-12-20');
    expect(note).toContain('The Forge');
  });
});
