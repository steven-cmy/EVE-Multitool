import { describe, expect, it } from 'vitest';
import type { ContractItem, ContractMatch } from '@/core/backend/contracts';
import {
  DEFAULT_CONTRACT_SORT,
  contractRow,
  countKinds,
  inLocation,
  sortContracts,
  toggleContractSort,
} from '../contractList';

const item = (over: Partial<ContractItem> = {}): ContractItem => ({
  typeId: 34,
  included: true,
  quantity: 10,
  isCopy: false,
  dynamic: false,
  ...over,
});

const contract = (over: Partial<ContractMatch> = {}): ContractMatch => ({
  contractId: 1,
  kind: 'sell',
  regionId: 10000002,
  locationId: 60003760,
  systemId: 30000142,
  price: 1000,
  reward: 0,
  buyout: 0,
  bids: 0,
  volume: 1,
  issuerId: 1,
  issuerCorporationId: 2,
  forCorporation: false,
  title: '',
  issued: '2026-12-10T00:00:00Z',
  expires: '2026-12-24T00:00:00Z',
  typeCount: 1,
  items: [item()],
  ...over,
});

describe('合同标签的行', () => {
  it('单品出售：单价 = 总价 ÷ 数量', () => {
    expect(contractRow(contract())).toMatchObject({ quantity: 10, price: 1000, unitPrice: 100, others: 0, requested: false });
  });

  it('收购用报酬，拍卖用当前出价、没人出价时用起拍价', () => {
    const buy = contractRow(contract({ kind: 'buy', price: 0, reward: 600, items: [item({ included: false, quantity: 3 })] }));
    expect(buy).toMatchObject({ quantity: 3, price: 600, unitPrice: 200, requested: true });
    expect(contractRow(contract({ kind: 'auction', price: 50, bid: 80, bids: 2 })).price).toBe(80);
    expect(contractRow(contract({ kind: 'auction', price: 50 })).price).toBe(50);
  });

  it('打包和以物易物没有单价；免费的价格是 0；纯以物易物没有价格', () => {
    expect(contractRow(contract({ typeCount: 4 }))).toMatchObject({ others: 3, unitPrice: undefined, price: 1000 });
    expect(contractRow(contract({ price: 0 }))).toMatchObject({ price: 0, unitPrice: undefined });
    const trade = contractRow(contract({ kind: 'trade', price: 0, typeCount: 2, items: [item({ included: false })] }));
    expect(trade).toMatchObject({ price: undefined, requested: true, unitPrice: undefined });
  });

  it('只有一种副本时带出副本属性，几种不同副本时不写', () => {
    const copy = item({ isCopy: true, quantity: 1, runs: 10, me: 8, te: 16 });
    expect(contractRow(contract({ items: [copy] })).copy).toEqual(copy);
    expect(contractRow(contract({ items: [copy, { ...copy, runs: 5 }] }))).toMatchObject({ quantity: 2, copy: undefined });
  });
});

describe('合同标签的筛选和排序', () => {
  const labels = { location: (row: ContractMatch) => String(row.locationId) };
  const rows = [
    contract({ contractId: 1, price: 3000 }),
    contract({ contractId: 2, price: 10, typeCount: 5 }),
    contract({ contractId: 3, price: 1000 }),
    contract({ contractId: 4, kind: 'auction', price: 5, typeCount: 2 }),
  ].map(contractRow);
  const ids = (list: typeof rows) => list.map((row) => row.contract.contractId);

  it('默认按单价，没有单价的在后面并按总价排；升降序都一样', () => {
    expect(ids(sortContracts(rows, DEFAULT_CONTRACT_SORT, labels))).toEqual([3, 1, 4, 2]);
    expect(ids(sortContracts(rows, { column: 'unitPrice', direction: 'desc' }, labels))).toEqual([1, 3, 4, 2]);
  });

  it('点同一列切换方向，点别的列从升序开始', () => {
    const once = toggleContractSort(DEFAULT_CONTRACT_SORT, 'price');
    expect(once).toEqual({ column: 'price', direction: 'asc' });
    expect(toggleContractSort(once, 'price').direction).toBe('desc');
    expect(ids(sortContracts(rows, once, labels))).toEqual([4, 2, 3, 1]);
  });

  it('按类型计数', () => {
    expect(countKinds(rows)).toEqual({ sell: 3, buy: 0, trade: 0, auction: 1 });
  });

  it('所选地点：空间站、星系、星域三种粒度', () => {
    const at = contract();
    expect(inLocation(at, { regionId: 10000002, stationId: 60003760 })).toBe(true);
    expect(inLocation(at, { regionId: 10000002, stationId: 60008494 })).toBe(false);
    expect(inLocation(at, { regionId: 10000002, systemId: 30000142 })).toBe(true);
    expect(inLocation(at, { regionId: 10000002, systemId: 30000144 })).toBe(false);
    expect(inLocation(at, { regionId: 10000043 })).toBe(false);
  });
});
