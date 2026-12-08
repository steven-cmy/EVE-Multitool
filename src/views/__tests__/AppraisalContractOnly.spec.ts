import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import AppraisalView from '../AppraisalView.vue';

const TYPES: Record<number, string> = { 34: 'Tritanium', 900: 'Armageddon Blueprint', 901: 'Abyssal Thing' };

vi.mock('@/api/sde', async (original) => ({
  ...(await original<typeof import('@/api/sde')>()),
  findTypeByExactName: async (name: string) =>
    Object.keys(TYPES).map(Number).find((id) => TYPES[id]!.toLowerCase() === name.toLowerCase()),
  getType: async (id: number) => ({ typeID: id, volume: 1, name: { en: TYPES[id] } }),
  loadAbyssalBases: async () => new Map([[901, [1]]]),
  getBlueprint: async () => ({
    blueprintTypeID: 900,
    activities: {
      copying: { time: 100 },
      manufacturing: { materials: [{ typeID: 34, quantity: 1000 }], products: [{ typeID: 9, quantity: 1 }] },
    },
  }),
}));
const marketStats = vi.fn<(location: unknown, ids: number[]) => Promise<Map<number, unknown>>>(
  async () => new Map([[34, { buy: { best: 3 }, sell: { best: 4 } }]]),
);
vi.mock('@/api/market', async (original) => ({
  ...(await original<typeof import('@/api/market')>()),
  getMarketStatsBatch: (...args: [unknown, number[]]) => marketStats(...args),
  getReferencePrices: async () => new Map([[34, { averagePrice: 5, adjustedPrice: 5 }]]),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

describe('估价页：只在合同里流通的物品', () => {
  beforeEach(() => {
    sessionStorage.clear();
    i18n.global.locale.value = 'en-US';
  });

  it('BPC 按拷贝成本、深渊装不估价，都带标注且不计入买卖合计', async () => {
    sessionStorage.setItem(
      'appraisal-session',
      JSON.stringify({
        text: [
          'Tritanium 100',
          'Armageddon Blueprint\t1\tBattleship Blueprint\tBlueprint\tBLUEPRINT COPY - Runs: 10 - Material Level: 2 - Productivity Level: 4',
          'Abyssal Thing\t1\tModule\tModule\t',
        ].join('\n'),
        mode: 'exact',
      }),
    );
    const wrapper = mount(AppraisalView, {
      global: {
        plugins: [createPinia(), i18n, router],
        stubs: { MarketLocationPicker: true, PriceMethodPicker: true, TypeImage: true },
      },
    });
    await flushPromises();
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3));

    // BPC 与深渊装不请求市场订单
    expect(marketStats.mock.calls.every(([, ids]) => ids.length === 1 && ids[0] === 34)).toBe(true);

    const text = wrapper.text();
    expect(text).toContain('Copy · 10 runs · copy cost');
    expect(text).toContain('Abyssal · not priced');
    expect(text).toContain('BPC at copy cost');
    expect(text).toContain('not sold on the market');
    // 买卖合计只含 Tritanium：买 3×100，卖 4×100
    const totals = wrapper.findAll('.appraisal-total').map((el) => el.text());
    expect(totals.find((t) => t.startsWith('Total buy'))).toContain('300.00');
    expect(totals.find((t) => t.startsWith('Total sell'))).toContain('400.00');
    // 拷贝成本 = 1000×5×0.02×10×(0.05+0.0025+0.04) = 92.5
    expect(totals.find((t) => t.startsWith('BPC at copy cost'))).toContain('92.50');
  });
});
