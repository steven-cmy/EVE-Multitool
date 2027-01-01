// @vitest-environment jsdom
import './virtualScrollEnv';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import AppraisalView from '../AppraisalView.vue';
import { contractKey, type ContractPrice, type ContractPriceRequest } from '@/core/backend/contracts';

const TYPES: Record<number, string> = {
  34: 'Tritanium',
  36: 'Mexallon',
  900: 'Armageddon Blueprint',
  910: 'Hammerhead II Blueprint',
  911: 'Navy Thing Blueprint',
  901: 'Abyssal Thing',
  902: 'Old Thing',
};

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) =>
    Object.keys(TYPES)
      .map(Number)
      .find((id) => TYPES[id]!.toLowerCase() === name.toLowerCase()),
  getType: async (id: number) => ({
    typeID: id,
    volume: 1,
    name: { en: TYPES[id] },
    // 911 是势力蓝图
    ...(id === 911 && { metaGroupID: 4 }),
    // 902 已下架（未发布）
    published: id !== 902,
  }),
  loadAbyssalBases: async () => new Map([[901, [1]]]),
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getBlueprintTable: async () => [
    {
      blueprintTypeID: 900,
      activities: {
        copying: { time: 100 },
        manufacturing: {
          materials: [{ typeID: 34, quantity: 1000 }],
          products: [{ typeID: 9, quantity: 1 }],
        },
        invention: {
          materials: [{ typeID: 35, quantity: 2 }],
          products: [{ typeID: 910, quantity: 10, probability: 0.34 }],
        },
      },
    },
    {
      blueprintTypeID: 910,
      activities: {
        manufacturing: {
          materials: [{ typeID: 34, quantity: 5 }],
          products: [{ typeID: 10, quantity: 1 }],
        },
      },
    },
    {
      blueprintTypeID: 911,
      activities: {
        copying: { time: 100 },
        manufacturing: {
          materials: [{ typeID: 34, quantity: 5 }],
          products: [{ typeID: 11, quantity: 1 }],
        },
      },
    },
  ],
}));
const contractPrices = vi.fn<(requests: ContractPriceRequest[]) => Promise<Map<string, ContractPrice>>>(
  async () => new Map(),
);
vi.mock('@/core/backend/contracts', async (original) => ({
  ...(await original<typeof import('@/core/backend/contracts')>()),
  getContractPrices: (requests: ContractPriceRequest[]) => contractPrices(requests),
}));
const marketStats = vi.fn<(location: unknown, ids: number[]) => Promise<Map<number, unknown>>>(
  async () => new Map([[34, { buy: { best: 3 }, sell: { best: 4 } }]]),
);
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStatsBatch: (...args: [unknown, number[]]) => marketStats(...args),
  getMarketOrders: async (_regionId: number, typeId: number) => {
    // 记到 marketStats 上，方便断言请求了哪些物品
    await marketStats(undefined, [typeId]);
    const order = { volume_remain: 1000, location_id: 60003760, type_id: typeId };
    return typeId === 34
      ? [
          { ...order, price: 3, is_buy_order: true },
          { ...order, price: 4, is_buy_order: false },
        ]
      : [];
  },
  getReferencePrices: async () =>
    new Map([
      [34, { averagePrice: 5, adjustedPrice: 5 }],
      [35, { averagePrice: 10, adjustedPrice: 10 }],
      [10, { averagePrice: 1000, adjustedPrice: 1000 }],
      [11, { averagePrice: 1000, adjustedPrice: 1000 }],
    ]),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

/** 点开页面上所有问号，返回弹出说明里的文字 */
async function helpText(wrapper: VueWrapper) {
  for (const button of wrapper.findAll('[data-test="help"]')) await button.trigger('click');
  return [...document.querySelectorAll('[data-test="help-text"]')].map((el) => el.textContent).join(' ');
}

describe('估价页：只在合同里流通的物品', () => {
  it('任何未发布的物品都不估价：不进合计，也不请求价格', async () => {
    sessionStorage.setItem(
      'appraisal-session',
      JSON.stringify({ submitted: 'Tritanium 100\nOld Thing 5', mode: 'exact' }),
    );
    const wrapper = mount(AppraisalView, {
      global: {
        plugins: [createPinia(), i18n, router],
        stubs: { MarketLocationPicker: true, TypeImage: true },
      },
    });
    await flushPromises();
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(2));
    expect(wrapper.text()).toContain('Removed from the game · not valued');
    expect(marketStats.mock.calls.every(([, ids]) => ids.length === 1 && ids[0] === 34)).toBe(true);
  });

  beforeEach(() => {
    contractPrices.mockReset();
    contractPrices.mockImplementation(async () => new Map());
    sessionStorage.clear();
    i18n.global.locale.value = 'en-US';
  });

  it('T1 按拷贝、T2 按发明、势力等不估价；深渊装不估价；都带标注且不计入买卖合计', async () => {
    sessionStorage.setItem(
      'appraisal-session',
      JSON.stringify({
        submitted: [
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
        stubs: { MarketLocationPicker: true, TypeImage: true },
      },
    });
    await flushPromises();
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(5));

    // BPC 估价一律用参考价：不为 BPC 的成品、材料、数据核心请求市场订单，只请求 Tritanium
    expect(marketStats.mock.calls.every(([, ids]) => ids.length === 1 && ids[0] === 34)).toBe(true);

    const text = wrapper.text();
    expect(text).toContain('Copy · 10 runs · low: copy cost');
    expect(text).toContain('Copy · 5 runs · low: invention cost');
    expect(text).toContain('Copy · 1 runs · faction / special blueprint');
    expect(text).toContain('Abyssal · not priced');
    expect(text).toContain('Estimate (low – high)');
    expect(await helpText(wrapper)).toContain('only prices taken from the market');

    // 准确价格的合计只含 Tritanium：买 3×100，卖 4×100，不含任何估价
    const totals = wrapper.findAll('.appraisal-total').map((el) => el.text());
    expect(totals.find((t) => t.startsWith('Total buy'))).toContain('300.00');
    expect(totals.find((t) => t.startsWith('Total sell'))).toContain('400.00');

    // 估价区间合计 = 准确合计 + 各份 BPC 的上下限之和：
    // T1（有原图，成品没价格：上限 = 下限 = 92.50）、T2 无原图（下限 = 发明成本，上限 = 剩余价值）、
    // 势力蓝图（SDE 里有拷贝活动，但按特殊蓝图下限 0，上限 = 剩余价值）；深渊装没有区间
    const probability = 0.34 * (1 + 5 / 40 + 10 / 30);
    // 发明任务费按产物算：EIV 5×5 = 25，25×0.02×0.0925；T1 拷贝仍是 9.25
    const t2Low = ((25 * 0.02 * 0.0925 + 2 * 10 + 9.25) / probability / 10) * 5;
    // T2：ME2、5 流程，材料 ceil(5×5×0.98) = 25 个 × 5；任务费 = 5×5×5×0.0925
    const t2Cost = 25 * 5 + 125 * 0.0925;
    const t2High = 5000 * (1 - 0.075) - t2Cost * 1.1;
    // 势力：ME0、1 流程，材料 5 个 × 5；任务费 = 5×5×0.0925
    const factionCost = 5 * 5 + 25 * 0.0925;
    const factionHigh = 1000 * (1 - 0.075) - factionCost * 1.1;
    const sumLow = 92.5 + t2Low;
    const sumHigh = 92.5 + t2High + factionHigh;
    const range = totals.find((t) => t.startsWith('Estimated range'))!;
    // 千分位随运行环境而异，比较前去掉
    const plain = range.replace(/,/g, '');
    expect(plain).toContain(`${(400 + sumLow).toFixed(2)} – ${(400 + sumHigh).toFixed(2)}`);
    expect(plain).toContain(`${(300 + sumLow).toFixed(2)} – ${(300 + sumHigh).toFixed(2)}`);
  });

  const mountWith = async (text: string, rowCount: number) => {
    sessionStorage.setItem(
      'appraisal-session',
      JSON.stringify({ text, submitted: text, mode: 'exact' }),
    );
    const wrapper = mount(AppraisalView, {
      global: {
        plugins: [createPinia(), i18n, router],
        stubs: { MarketLocationPicker: true, TypeImage: true },
      },
    });
    await flushPromises();
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(rowCount));
    return wrapper;
  };
  const clickForm = async (wrapper: ReturnType<typeof mount>, scope: string, label: string) => {
    const buttons = wrapper.findAll(`${scope} .n-radio-button`);
    await buttons
      .find((button) => button.text() === label)!
      .find('input')
      .setValue(true);
    await flushPromises();
  };

  it('没写明版本的 T1 蓝图默认按副本估，并标出；可以逐个切成原版按市场价取', async () => {
    marketStats.mockClear();
    const wrapper = await mountWith('Tritanium 100\nArmageddon Blueprint 1', 2);
    expect(wrapper.text()).toContain('Version not stated: assumed copy');
    expect(wrapper.text()).toContain('Copy · 1 runs');
    expect(marketStats.mock.calls.every(([, ids]) => !ids.includes(900))).toBe(true);

    await clickForm(wrapper, 'tbody tr:nth-child(2)', 'Original');
    expect(wrapper.text()).not.toContain('Copy · 1 runs');
    expect(marketStats.mock.calls.some(([, ids]) => ids.includes(900))).toBe(true);
  });

  it('整体切换：所有能切换的蓝图一起换版本；合同里明确写了的也跟着换', async () => {
    marketStats.mockClear();
    const wrapper = await mountWith(
      [
        'Armageddon Blueprint 1',
        'Armageddon Blueprint\t1\tBattleship Blueprint\tBlueprint\tBLUEPRINT COPY - Runs: 10 - Material Level: 2 - Productivity Level: 4',
      ].join('\n'),
      2,
    );
    expect(wrapper.text()).toContain('Copy · 10 runs');
    await clickForm(wrapper, '.appraisal-form-all', 'Original');
    expect(wrapper.text()).not.toContain('runs');
    expect(marketStats.mock.calls.some(([, ids]) => ids.includes(900))).toBe(true);
    await clickForm(wrapper, '.appraisal-form-all', 'Copy');
    expect(wrapper.text()).toContain('Copy · 10 runs');
    expect(wrapper.text()).toContain('Copy · 1 runs');
  });

  it('没有原版的蓝图（T2 能发明、势力蓝图）只能是副本：不显示切换，也不标“未写明”', async () => {
    const wrapper = await mountWith('Hammerhead II Blueprint 1\nNavy Thing Blueprint 1', 2);
    expect(wrapper.text()).toContain('Copy · 1 runs · low: invention cost');
    expect(wrapper.text()).toContain('Copy · 1 runs · faction / special blueprint');
    expect(wrapper.text()).not.toContain('Version not stated');
    expect(wrapper.find('.appraisal-form-all').exists()).toBe(false);
    expect(wrapper.find('.appraisal-form').exists()).toBe(false);
  });

  it('合同详情只有 ME / TE（没有运行数）的蓝图是明确的原版：按市场价，不标“未写明”', async () => {
    const wrapper = await mountWith(
      'Hammerhead II Blueprint\t1\tDrone Blueprint\tBlueprint\tMaterial Level: 10 - Productivity Level: 20',
      1,
    );
    expect(wrapper.text()).not.toContain('Version not stated');
    expect(wrapper.text()).not.toContain('runs');
  });

  const contractRow = (n: number, low: number, median: number, basis: ContractPrice['basis']): ContractPrice => ({
    n,
    min: low,
    low,
    median,
    basis,
    snapshotAt: Date.UTC(2026, 11, 18, 14, 31),
  });
  const BPC10 =
    'Armageddon Blueprint\t1\tBattleship Blueprint\tBlueprint\tBLUEPRINT COPY - Runs: 10 - Material Level: 2 - Productivity Level: 4';

  it('有合同数据：BPC、深渊装备、市场没价的物品用合同挂价区间，一次批量请求，不进买卖合计', async () => {
    contractPrices.mockImplementation(async (requests) => {
      const answers = new Map<string, ContractPrice>();
      for (const request of requests) {
        if (request.typeId === 900) {
          answers.set(contractKey(request), contractRow(12, 1000, 2000, 'any_me'));
        } else if (request.typeId === 901) {
          answers.set(contractKey(request), contractRow(7, 300, 500, 'type'));
        } else if (request.typeId === 36) {
          answers.set(contractKey(request), contractRow(5, 20, 30, 'type'));
        }
      }
      return answers;
    });
    const wrapper = await mountWith(['Tritanium 100', 'Mexallon 10', BPC10, 'Abyssal Thing'].join('\n'), 4);

    // 一次批量请求；Tritanium 有市场价，不在里面；BPC 带流程数和 ME
    await vi.waitFor(() => expect(contractPrices).toHaveBeenCalledTimes(1));
    const requests = contractPrices.mock.calls[0]![0];
    expect(requests).toHaveLength(3);
    expect(requests).toContainEqual({ typeId: 900, copy: true, runs: 10, me: 2 });
    expect(requests).toContainEqual({ typeId: 901 });
    expect(requests).toContainEqual({ typeId: 36 });

    await vi.waitFor(() => expect(wrapper.text()).toContain('Abyssal · contract asks · 7 listings · rolls not considered'));
    const text = wrapper.text();
    expect(text).toContain('Copy · 10 runs · contract asks · 12 listings · any ME/TE');
    expect(text).toContain('Contract asks · 5 listings');
    expect(text).not.toContain('Abyssal · not priced');
    expect(await helpText(wrapper)).toContain('Contract prices come from public single-item contracts');

    // 买卖合计只含 Tritanium（买 3×100，卖 4×100），合同价只进区间：
    // 低 = 1000 + 300 + 20×10，高 = 2000 + 500 + 30×10
    const totals = wrapper.findAll('.appraisal-total').map((el) => el.text());
    expect(totals.find((t) => t.startsWith('Total buy'))).toContain('300.00');
    expect(totals.find((t) => t.startsWith('Total sell'))).toContain('400.00');
    const range = totals.find((t) => t.startsWith('Estimated range'))!.replace(/,/g, '');
    expect(range).toContain('1900.00 – 3200.00');
    expect(range).toContain('1800.00 – 3100.00');
  });

  it('没有合同数据时保持原样：BPC 用估算，深渊装备不估价，没价的物品不出区间', async () => {
    const wrapper = await mountWith(['Tritanium 100', 'Mexallon 10', BPC10, 'Abyssal Thing'].join('\n'), 4);
    await vi.waitFor(() => expect(contractPrices).toHaveBeenCalled());
    await flushPromises();
    expect(wrapper.text()).toContain('Copy · 10 runs · low: copy cost');
    expect(wrapper.text()).toContain('Abyssal · not priced');
    expect(wrapper.text()).not.toContain('contract asks');
    expect(wrapper.text()).not.toContain('Contract asks');
    expect(wrapper.text()).not.toContain('Contract prices come from');
  });

  it('同一物品多行只请求一次，没有需要合同价的行时不发请求', async () => {
    await mountWith('Tritanium 100', 1);
    await flushPromises();
    expect(contractPrices).not.toHaveBeenCalled();
    contractPrices.mockClear();
    await mountWith(['Abyssal Thing', 'Abyssal Thing'].join('\n'), 1);
    await vi.waitFor(() => expect(contractPrices).toHaveBeenCalledTimes(1));
    expect(contractPrices.mock.calls[0]![0]).toHaveLength(1);
  });
});
