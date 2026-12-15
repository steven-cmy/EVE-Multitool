// @vitest-environment jsdom
import './virtualScrollEnv';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import AppraisalView from '../AppraisalView.vue';

const COUNT = 400;

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) => {
    const match = /^Item(\d+)$/.exec(name);
    return match ? 9_000_000 + Number(match[1]) : undefined;
  },
  getType: async (id: number) => ({ typeID: id, volume: 1, name: { en: `Item${id - 9_000_000}` } }),
}));

const delay = { ms: 0 };
const orders = vi.fn(async (...args: [number, number]) => {
  void args;
  if (delay.ms > 0) {
    await new Promise((resolve) => setTimeout(resolve, delay.ms));
  }
  return [
    { price: 10, volume_remain: 1000, is_buy_order: false, location_id: 60003760, type_id: 0 },
    { price: 5, volume_remain: 1000, is_buy_order: true, location_id: 60003760, type_id: 0 },
  ];
});
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketOrders: (regionId: number, typeId: number) => orders(regionId, typeId),
  getReferencePrices: async () => new Map(),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const text = Array.from({ length: COUNT }, (_, i) => `Item${i + 1} 2`).join('\n');

const mountWithSession = () => {
  sessionStorage.setItem('appraisal-session', JSON.stringify({ text, mode: 'exact', submitted: text }));
  return mount(AppraisalView, {
    global: { plugins: [createPinia(), i18n, router], stubs: { MarketLocationPicker: true, TypeImage: true } },
  });
};

const totals = (wrapper: VueWrapper) =>
  wrapper.findAll('.appraisal-total .price').map((el) => el.attributes('aria-label'));

describe('估价页：成交模式没有物品上限', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    orders.mockClear();
    delay.ms = 0;
    i18n.global.locale.value = 'en-US';
  });

  it('后端不可用时逐个直连、不截断，没有「只计算前 300 个」提示', { timeout: 30_000 }, async () => {
    const wrapper = mountWithSession();
    await vi.waitFor(() => expect(orders).toHaveBeenCalledTimes(COUNT), { timeout: 10_000 });
    await flushPromises();
    await vi.waitFor(() => expect(totals(wrapper)).toEqual(['ISK 4,000.00', 'ISK 8,000.00']), { timeout: 15_000 });
    expect(wrapper.text()).not.toContain('only the first 300');
    expect(wrapper.text()).not.toContain('Backend unavailable');
  });

  it('直连时显示提示与取消按钮；取消后保留已取到的部分', async () => {
    delay.ms = 20;
    const wrapper = mountWithSession();
    await vi.waitFor(() => expect(wrapper.text()).toContain('fetching orders directly from ESI'), { timeout: 5000 });
    const cancel = wrapper.findAll('button').find((button) => button.text() === 'Cancel');
    expect(cancel).toBeTruthy();
    await cancel!.trigger('click');
    await vi.waitFor(() => expect(wrapper.text()).toContain('Cancelled:'), { timeout: 10_000 });
    expect(orders.mock.calls.length).toBeLessThan(COUNT);
    expect(wrapper.text()).not.toContain('fetching orders directly from ESI');
    // 已取到的物品仍然计入合计
    const done = orders.mock.calls.length;
    await vi.waitFor(() => expect(totals(wrapper)[1]).toBe(`ISK ${(done * 20).toLocaleString('en-US')}.00`));
  });
});
