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
    {
      blueprintTypeID: 910,
      activities: {
        manufacturing: { materials: [{ typeID: 34, quantity: 5 }], products: [{ typeID: 10, quantity: 1 }] },
      },
    },
    { blueprintTypeID: 911, activities: { manufacturing: { materials: [{ typeID: 34, quantity: 5 }] } } },
  ],
}));
const marketStats = vi.fn<(location: unknown, ids: number[]) => Promise<Map<number, unknown>>>(
  async () => new Map([
      [34, { buy: { best: 3 }, sell: { best: 4 } }],
      [35, { buy: { best: 9 }, sell: { best: 10 } }],
      [10, { buy: { best: 900 }, sell: { best: 1000 } }],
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
    expect(marketStats.mock.calls.every(([, ids]) => ids.every((id) => [9, 10, 34, 35].includes(id)))).toBe(true);

    const text = wrapper.text();
    expect(text).toContain('Copy · 10 runs · low: copy cost');
    expect(text).toContain('Copy · 5 runs · low: invention cost');
    expect(text).toContain('Copy · 1 runs · no copy or invention path');
    expect(text).toContain('Abyssal · not priced');
    expect(text).toContain('Estimate (low – high)');
    expect(text).toContain('only prices taken from the market');

    // 准确价格的合计只含 Tritanium：买 3×100，卖 4×100，不含任何估价
    const totals = wrapper.findAll('.appraisal-total').map((el) => el.text());
    expect(totals.find((t) => t.startsWith('Total buy'))).toContain('300.00');
    expect(totals.find((t) => t.startsWith('Total sell'))).toContain('400.00');

    // 估价区间合计 = 准确合计 + 各份 BPC 的上下限之和
    // T1（成品没价格，上限 = 下限 = 92.50）+ T2（下限 38.82，上限 = 剩余价值）；势力蓝图和深渊装没有区间
    const probability = 0.34 * (1 + 5 / 40 + 10 / 30);
    const t2Low = ((9.25 + 2 * 10 + 9.25) / probability / 10) * 5;
    // ME2、5 流程：材料 ceil(5×5×0.98) = 25 个 × 4；EIV = 5×5×5×... = 125，任务费 = 125×0.0925
    const t2Cost = 25 * 4 + 125 * 0.0925;
    const t2High = 5000 * (1 - 0.075) - t2Cost * 1.1;
    const range = totals.find((t) => t.startsWith('Estimated range'))!;
    // 千分位随运行环境而异，比较前去掉
    const plain = range.replace(/,/g, '');
    expect(plain).toContain(`${(400 + 92.5 + t2Low).toFixed(2)} – ${(400 + 92.5 + t2High).toFixed(2)}`);
    expect(plain).toContain(`${(300 + 92.5 + t2Low).toFixed(2)} – ${(300 + 92.5 + t2High).toFixed(2)}`);
  });
});
