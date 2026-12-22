// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { computeStats } from '@/core/capabilities/prices/stats';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import TypeMarketPanel from '../TypeMarketPanel.vue';

const THE_FORGE = 10000002;
const getStats = vi.fn<(...args: unknown[]) => Promise<ReturnType<typeof computeStats>>>(async () => computeStats(34, []));
const getHistory = vi.fn<(...args: unknown[]) => Promise<never[]>>(async () => []);
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStats: (...args: unknown[]) => getStats(...args),
  getMarketHistory: (...args: unknown[]) => getHistory(...args),
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  listRegions: async () => [{ regionID: THE_FORGE, name: { en: 'The Forge' } }],
}));

const type = { typeID: 34, marketGroupID: 1857, published: true, name: { en: 'Tritanium' } } as never;

const mountPanel = async () => {
  const wrapper = mount(TypeMarketPanel, {
    props: { type },
    global: {
      plugins: [i18n],
      stubs: { MarketOrderList: true, TypeContracts: true, MarketAnalysis: true, MarketSkeleton: true },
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

  it('刷新后恢复成全宇宙：分析标签在，按所选星系的星域取数并写明原因', async () => {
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
});
