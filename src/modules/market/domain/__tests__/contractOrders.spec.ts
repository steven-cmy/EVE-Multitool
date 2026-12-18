import { describe, expect, it } from 'vitest';
import type { ContractOrder } from '@/core/backend/contracts';
import { computeStats, type MarketOrder } from '@/core/capabilities/prices/stats';
import { contractOrderId, contractToOrder, isContractOrder, mergeContractOrders } from '../contractOrders';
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

describe('合同并入卖单列表', () => {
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
