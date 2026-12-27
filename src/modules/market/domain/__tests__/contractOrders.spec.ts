import { describe, expect, it, vi } from 'vitest';
import * as backend from '@/core/backend/contracts';
import type { ContractOrder } from '@/core/backend/contracts';
import { computeSideStats, computeStats, type MarketOrder } from '@/core/capabilities/prices/stats';
import {
  contractOrderId,
  contractToOrder,
  contractsToOrders,
  getStatsContractOrders,
  isContractOrder,
  mergeContractOrders,
  sideStatsWithContracts,
} from '../contractOrders';
import { sortOrders } from '../orderSort';
import { defaultSort } from '../orderPrefs';

const contract = (over: Partial<ContractOrder> = {}): ContractOrder => ({
  contractId: 238379923,
  typeId: 34,
  regionId: 10000002,
  locationId: 60003760,
  systemId: 30000142,
  price: 1000,
  quantity: 10,
  unitPrice: 100,
  isCopy: false,
  issued: '2026-12-10T00:00:00Z',
  expires: '2026-12-24T00:00:00Z',
  dynamic: false,
  ...over,
});

const sell = (id: number, price: number): MarketOrder => ({
  order_id: id,
  type_id: 34,
  is_buy_order: false,
  price,
  volume_remain: 5,
  location_id: 60003760,
});

describe('合同转成卖单行', () => {
  it('价格用单价，数量和位置照抄，有效期折成天数，并带合同标记', () => {
    const order = contractToOrder(contract(), 1_000);
    expect(order).toMatchObject({
      order_id: contractOrderId(238379923),
      is_buy_order: false,
      price: 100,
      volume_remain: 10,
      location_id: 60003760,
      system_id: 30000142,
      duration: 14,
    });
    expect(isContractOrder(order)).toBe(true);
    expect(order.contract).toMatchObject({ id: 238379923, isCopy: false, snapshotAt: 1_000 });
    expect(order.order_id).toBeLessThan(0);
  });

  it('副本带流程数和 ME / TE', () => {
    const order = contractToOrder(
      contract({ isCopy: true, runs: 10, me: 8, te: 16, quantity: 1, price: 450, unitPrice: 450 }),
      0,
    );
    expect(order.contract).toMatchObject({ isCopy: true, runs: 10, me: 8, te: 16 });
  });
});

describe('收购合同转成买单行', () => {
  it('价格是报酬 ÷ 数量，要在合同所在的空间站一次交齐', () => {
    const [, order] = contractsToOrders({
      snapshotAt: 5,
      orders: [contract()],
      buyOrders: [contract({ contractId: 7, price: 600, quantity: 3, unitPrice: 200 })],
    });
    expect(order).toMatchObject({
      order_id: contractOrderId(7),
      is_buy_order: true,
      price: 200,
      volume_remain: 3,
      min_volume: 3,
      range: 'station',
    });
    expect(order!.contract).toMatchObject({ id: 7, snapshotAt: 5 });
  });
});

describe('合同并入订单列表', () => {
  const normal = [sell(1, 90), sell(2, 150)];
  const contracts = [contractToOrder(contract(), 0)];

  it('与普通卖单按同一价格排序', () => {
    const merged = mergeContractOrders(normal, contracts, true);
    const sorted = sortOrders(merged, defaultSort('sell'), { locationLabel: () => '' });
    expect(sorted.map((order) => order.price)).toEqual([90, 100, 150]);
    expect(sorted.map(isContractOrder)).toEqual([false, true, false]);
  });

  it('开关关闭、没有合同时原样返回', () => {
    expect(mergeContractOrders(normal, contracts, false)).toBe(normal);
    expect(mergeContractOrders(normal, [], true)).toBe(normal);
  });

  it('合同只存在于合并后的新数组：原订单数组不变，最低价、深度等统计不受影响', () => {
    const before = computeStats(34, normal);
    mergeContractOrders(normal, contracts, true);
    expect(normal).toHaveLength(2);
    const after = computeStats(34, normal);
    expect(after.sell).toEqual(before.sell);
    expect(after.buy).toEqual(before.buy);
    // 合并后的数组才含合同；统计一律用原订单数组，所以最低价仍是 90
    expect(before.sell.best).toBe(90);
  });
});

describe('合同计入统计', () => {
  const orig = contract({ contractId: 1, unitPrice: 50, price: 500, quantity: 10 });
  const copy = contract({ contractId: 2, isCopy: true, runs: 5, me: 1, te: 1, quantity: 1, price: 10, unitPrice: 10 });
  const other = contract({ contractId: 3, typeId: 35, unitPrice: 1, price: 1, quantity: 1 });

  it('卖单一侧用市场卖单 + 合同，副本合同和别的物品的合同不计入，买单不变', async () => {
    vi.spyOn(backend, 'getContractOrders').mockResolvedValue({ snapshotAt: 0, orders: [orig, copy, other], buyOrders: [] });
    const contracts = await getStatsContractOrders(34, 10000002, 60003760);
    expect(contracts.map((order) => order.contract?.id)).toEqual([1]);
    const market = [sell(1, 90), sell(2, 150), { ...sell(3, 80), is_buy_order: true }];
    const without = computeStats(34, market);
    const merged = sideStatsWithContracts(market, contracts, 'sell');
    expect(without.sell.best).toBe(90);
    expect(merged.best).toBe(50);
    expect(merged.orderCount).toBe(3);
    expect(merged.volume).toBe(20);
    // 与直接对合并订单调用 computeSideStats 一致，没有另写算法
    expect(merged).toEqual(computeSideStats([sell(1, 90), sell(2, 150), ...contracts], 'sell'));
  });

  it('收购合同只进买单一侧，出售合同只进卖单一侧', async () => {
    vi.spyOn(backend, 'getContractOrders').mockResolvedValue({
      snapshotAt: 0,
      orders: [orig],
      buyOrders: [contract({ contractId: 7, price: 600, quantity: 3, unitPrice: 200 })],
    });
    const contracts = await getStatsContractOrders(34, 10000002, 60003760);
    const market = [sell(1, 90), { ...sell(3, 80), is_buy_order: true }];
    const sellSide = sideStatsWithContracts(market, contracts, 'sell');
    const buySide = sideStatsWithContracts(market, contracts, 'buy');
    expect([sellSide.best, sellSide.orderCount]).toEqual([50, 2]);
    expect([buySide.best, buySide.orderCount, buySide.volume]).toEqual([200, 2, 8]);
  });

  it('按交易中心的空间站过滤合同', async () => {
    vi.spyOn(backend, 'getContractOrders').mockResolvedValue({
      snapshotAt: 0,
      orders: [orig, contract({ contractId: 9, locationId: 60008494 })],
      buyOrders: [],
    });
    expect(await getStatsContractOrders(34, 10000002, 60003760)).toHaveLength(1);
    expect(await getStatsContractOrders(34, 10000002)).toHaveLength(2);
  });

  it('只有订单列表、分析页、估价和生产计划的图纸参考价用合同数据：其他模块（估价取价、配装等）和工业的材料、产物价格不引用它', () => {
    const files = import.meta.glob('/src/**/*.{ts,vue}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const users = Object.entries(files)
      .filter(([path]) => !path.includes('__tests__'))
      .filter(([, source]) => /backend\/contracts'|domain\/contractOrders'|\.\/contractOrders'/.test(source))
      .map(([path]) => path)
      .sort();
    expect(users).toEqual([
      '/src/modules/appraisal/domain/row.ts',
      '/src/modules/appraisal/ui/AppraisalView.vue',
      '/src/modules/industry/store/usePlan.ts',
      // 只看公开合同里有没有蓝图的原版和拷贝，不用价格
      '/src/modules/items/ui/useBlueprintKinds.ts',
      '/src/modules/market/domain/contractList.ts',
      '/src/modules/market/domain/contractOrders.ts',
      '/src/modules/market/ui/MarketOrderList.vue',
      '/src/modules/market/ui/TypeMarketAnalysis.vue',
      '/src/modules/market/ui/analysis/DepthPanel.vue',
      '/src/modules/market/ui/contracts/ContractDetailModal.vue',
      '/src/modules/market/ui/contracts/TypeContracts.vue',
      '/src/modules/market/ui/contracts/useContractItemText.ts',
    ]);
  });
});
