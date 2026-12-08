import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import AppraisalView from '../AppraisalView.vue';

const TYPES: Record<number, string> = {
  34: 'Tritanium',
  900: 'Armageddon Blueprint',
  910: 'Hammerhead II Blueprint',
  911: 'Navy Thing Blueprint',
  901: 'Abyssal Thing',
};

vi.mock('@/api/sde', async (original) => ({
  ...(await original<typeof import('@/api/sde')>()),
  findTypeByExactName: async (name: string) =>
    Object.keys(TYPES).map(Number).find((id) => TYPES[id]!.toLowerCase() === name.toLowerCase()),
  getType: async (id: number) => ({ typeID: id, volume: 1, name: { en: TYPES[id] } }),
  loadAbyssalBases: async () => new Map([[901, [1]]]),
}));
vi.mock('@/api/sde/industry', async (original) => ({
  ...(await original<typeof import('@/api/sde/industry')>()),
  getBlueprintTable: async () => [
    {
      blueprintTypeID: 900,
      activities: {
        copying: { time: 100 },
        manufacturing: { materials: [{ typeID: 34, quantity: 1000 }], products: [{ typeID: 9, quantity: 1 }] },
        invention: {
          materials: [{ typeID: 35, quantity: 2 }],
          products: [{ typeID: 910, quantity: 10, probability: 0.34 }],
        },
      },
    },
    { blueprintTypeID: 910, activities: { manufacturing: { materials: [{ typeID: 34, quantity: 5 }] } } },
    { blueprintTypeID: 911, activities: { manufacturing: { materials: [{ typeID: 34, quantity: 5 }] } } },
  ],
}));
const marketStats = vi.fn<(location: unknown, ids: number[]) => Promise<Map<number, unknown>>>(
  async () => new Map([
      [34, { buy: { best: 3 }, sell: { best: 4 } }],
      [35, { buy: { best: 9 }, sell: { best: 10 } }],
    ]),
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

  it('T1 按拷贝、T2 按发明、势力等不估价；深渊装不估价；都带标注且不计入买卖合计', async () => {
    sessionStorage.setItem(
      'appraisal-session',
      JSON.stringify({
        text: [
          'Tritanium 100',
          'Armageddon Blueprint\t1\tBattleship Blueprint\tBlueprint\tBLUEPRINT COPY - Runs: 10 - Material Level: 2 - Productivity Level: 4',
          'Hammerhead II Blueprint\t1\tDrone Blueprint\tBlueprint\tBLUEPRINT COPY - Runs: 5 - Material Level: 2 - Productivity Level: 4',
          'Navy Thing Blueprint\t1\tBlueprint\tBlueprint\tBLUEPRINT COPY - Runs: 1 - Material Level: 0 - Productivity Level: 0',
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
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(5));

    // BPC 与深渊装不请求市场订单
    // （T2 的发明路径需要数据核心 35 的价格，所以会一起请求）
    expect(marketStats.mock.calls.every(([, ids]) => ids.every((id) => id === 34 || id === 35))).toBe(true);

    const text = wrapper.text();
    expect(text).toContain('Copy · 10 runs · copy cost');
    expect(text).toContain('Copy · 5 runs · invention cost');
    expect(text).toContain('Copy · 1 runs · not priced');
    expect(text).toContain('Abyssal · not priced');
    expect(text).toContain('BPC at replacement cost');
    expect(text).toContain('not sold on the market');
    // 买卖合计只含 Tritanium：买 3×100，卖 4×100
    const totals = wrapper.findAll('.appraisal-total').map((el) => el.text());
    expect(totals.find((t) => t.startsWith('Total buy'))).toContain('300.00');
    expect(totals.find((t) => t.startsWith('Total sell'))).toContain('400.00');
    // 拷贝成本 92.5（1000×5×0.02×10×0.0925）+ 发明成本（5 流程）≈ 38.82
    const probability = 0.34 * (1 + 5 / 40 + 10 / 30);
    const expected = 92.5 + ((9.25 + 2 * 10 + 9.25) / probability / 10) * 5;
    expect(totals.find((t) => t.startsWith('BPC at replacement cost'))).toContain(expected.toFixed(2));
  });
});
