import { describe, expect, it } from 'vitest';
import type { MarketStats } from '@/core/capabilities/prices/stats';
import { defaultPrice } from '../plan/profiles';
import { isUntouched, parsePriceLines, parsePriceNumber, parsePriceTable, placeKey, placeLocation, priceOrNaN, priceValues, resolvePrices } from '../prices';

const side = (best: number) => ({ best, weightedAverage: best, median: best, percentile: best, volume: 1, orderCount: 1 });
const stats = new Map<number, MarketStats>([
  [1, { typeId: 1, buy: side(10), sell: side(20), fetchedAt: 0 }],
  [2, { typeId: 2, buy: side(11), sell: side(21), fetchedAt: 0 }],
  [3, { typeId: 3, buy: side(0), sell: side(0), fetchedAt: 0 }],
]);
const sell = { side: 'sell', method: 'best' } as const;

describe('resolvePrices', () => {
  it('手动优先，其次储存，最后市场；每个价格带来源', () => {
    const items = resolvePrices([1, 2], stats, { ...sell, source: 'stored' }, { 1: 5 }, { 1: 6, 2: 7 });
    expect(items.get(1)).toEqual({ price: 5, origin: 'manual' });
    expect(items.get(2)).toEqual({ price: 7, origin: 'stored' });
  });
  it('储存表里没有的退回市场价；没选储存价格时不看储存表', () => {
    expect(resolvePrices([1], stats, { ...sell, source: 'stored' }, {}, { 2: 7 }).get(1)).toEqual({ price: 20, origin: 'market' });
    expect(resolvePrices([2], stats, sell, {}, { 2: 7 }).get(2)).toEqual({ price: 21, origin: 'market' });
  });
  it('没有价格的不在结果里，参与计算时得到 NaN 而不是 0', () => {
    const prices = priceValues(resolvePrices([1, 3, 4], stats, sell));
    expect([...prices.keys()]).toEqual([1]);
    expect(priceOrNaN(prices, 3)).toBeNaN();
  });
});

describe('粘贴价格', () => {
  it.each([
    ['5.2', 5.2],
    ['5,20', 5.2],
    ['1,234,567', 1234567],
    ['1,234.56 ISK', 1234.56],
    ['1.234,56', 1234.56],
    ['5万', 50000],
    ['0', undefined],
    ['abc', undefined],
  ])('%s', (text, value) => {
    expect(parsePriceNumber(text)).toBe(value);
  });
  it('名称带空格和数字、物品 ID、表格列都能读；读不出的行列出来', () => {
    const { rows, skipped } = parsePriceLines('Tritanium 5.2\nWarrior II 400,000 ISK\n34\t6\nHammerhead II\t5\t1,000.00\nPyerite\n');
    expect(rows.map(({ ref, price }) => ({ ref, price }))).toEqual([
      { ref: 'Tritanium', price: 5.2 },
      { ref: 'Warrior II', price: 400000 },
      { ref: 34, price: 6 },
      { ref: 'Hammerhead II', price: 1000 },
    ]);
    expect(skipped).toEqual(['Pyerite']);
  });
  it('存下来的表只留正数', () => {
    expect(parsePriceTable({ 34: 5, 35: 0, x: 1, 36: '7' })).toEqual({ 34: 5 });
    expect(parsePriceTable(null)).toEqual({});
  });
});

describe('取价地点', () => {
  it('交易中心、星系、星域互相转换', () => {
    for (const location of [defaultPrice().materials.location, { regionId: 10000002, systemId: 30000144 }, { regionId: 10000043 }]) {
      expect(placeLocation(placeKey(location))).toEqual(location);
    }
    expect(placeLocation('r:x')).toBeUndefined();
  });
  it('改过地点、来源或手动价格就不算出厂设置', () => {
    const initial = defaultPrice();
    expect(isUntouched(defaultPrice(), initial)).toBe(true);
    expect(isUntouched({ ...initial, overrides: { 34: 1 } }, initial)).toBe(false);
    expect(isUntouched({ ...initial, materials: { ...initial.materials, side: 'buy' } }, initial)).toBe(false);
  });
});
