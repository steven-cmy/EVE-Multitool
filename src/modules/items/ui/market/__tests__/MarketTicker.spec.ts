// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import MarketTicker from '../MarketTicker.vue';
import { TICKER_LIMIT } from '../ticker';

const api = vi.hoisted(() => ({ stats: vi.fn(), history: vi.fn() }));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getType: async (id: number) => ({ typeID: id, name: { en: `Item ${id}` } }),
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStats: (...args: unknown[]) => api.stats(...args),
  getMarketHistory: (...args: unknown[]) => api.history(...args),
}));
vi.mock('@/modules/items/store/QuickbarStore', () => ({
  useQuickbarStore: () => quickbar,
}));

const quickbar = vi.hoisted(() => ({ state: { pinned: [] as number[] } }));

const mountTicker = () =>
  mount(MarketTicker, {
    global: { plugins: [i18n], stubs: { TypeImage: true, RouterLink: { template: '<a><slot /></a>' } } },
  });

describe('滚动价格条', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    api.stats.mockReset().mockResolvedValue({ sell: { best: 5, volume: 1, orderCount: 1 } });
    api.history.mockReset().mockResolvedValue([]);
    quickbar.state.pinned = [];
  });

  it('钉住很多时也只取有限个物品的价格', async () => {
    quickbar.state.pinned = Array.from({ length: 300 }, (_, index) => 50_000 + index);
    const wrapper = mountTicker();
    await flushPromises();
    expect(api.stats).toHaveBeenCalledTimes(TICKER_LIMIT);
    wrapper.unmount();
  });

  it('取到一个显示一个，不等慢的物品和历史', async () => {
    api.stats.mockImplementation((_location: unknown, id: number) =>
      id === 34 ? Promise.resolve({ sell: { best: 5, volume: 1, orderCount: 1 } }) : new Promise(() => {}),
    );
    api.history.mockReturnValue(new Promise(() => {}));
    const wrapper = mountTicker();
    await flushPromises();
    // 内容复制两份无缝循环
    expect(wrapper.findAll('.ticker-item')).toHaveLength(2);
    wrapper.unmount();
  });
});
