import { describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/api/market/stats';
import {
  buyInRange,
  markOrder,
  rangeJumps,
  routeJumps,
  splitLocation,
  systemsNeedingRoute,
  type MarkContext,
} from '../orderMarks';

const HERE = 30000142;
const DOCK = 60003760;

const context = (extra: Partial<MarkContext> = {}): MarkContext => ({
  currentSystemId: HERE,
  currentDockId: DOCK,
  currentRegionId: 10000002,
  path: new Set([HERE, 30000144, 30000001]),
  regionOf: (id) => (id === 30000999 ? 10000043 : 10000002),
  jumpsTo: (id) => ({ 30000144: 1, 30000145: 3 })[id],
  ...extra,
});

const order = (extra: Partial<MarketOrder> = {}): MarketOrder => ({
  is_buy_order: false,
  price: 100,
  volume_remain: 1,
  location_id: DOCK,
  type_id: 34,
  system_id: HERE,
  ...extra,
});

describe('markOrder 卖单', () => {
  it('当前星系且当前空间站：淡绿，无背景', () => {
    expect(markOrder(order(), context())).toEqual({ onPath: true, tone: 'near', background: undefined });
  });

  it('当前星系但不在当前空间站：淡绿 + 黄色背景', () => {
    expect(markOrder(order({ location_id: 60000001 }), context())).toMatchObject({
      tone: 'near',
      background: 'dock',
    });
  });

  it('未停靠时，当前星系的卖单都标黄色背景', () => {
    expect(markOrder(order(), context({ currentDockId: undefined }))).toMatchObject({ background: 'dock' });
  });

  it('其他星系的卖单不标颜色，只标是否在路径上', () => {
    expect(markOrder(order({ system_id: 30000144 }), context())).toEqual({ onPath: true });
    expect(markOrder(order({ system_id: 30000145 }), context())).toEqual({ onPath: false });
  });
});

describe('buyInRange', () => {
  const buy = (extra: Partial<MarketOrder>) => order({ is_buy_order: true, ...extra });

  it('station：必须停靠在同一空间站', () => {
    expect(buyInRange(buy({ range: 'station' }), context())).toBe(true);
    expect(buyInRange(buy({ range: 'station', location_id: 1 }), context())).toBe(false);
    expect(buyInRange(buy({ range: 'station' }), context({ currentDockId: undefined }))).toBe(false);
  });

  it('solarsystem：同星系', () => {
    expect(buyInRange(buy({ range: 'solarsystem' }), context())).toBe(true);
    expect(buyInRange(buy({ range: 'solarsystem', system_id: 30000144 }), context())).toBe(false);
  });

  it('region：同星域；星域未知时无法判断', () => {
    expect(buyInRange(buy({ range: 'region', system_id: 30000144 }), context())).toBe(true);
    expect(buyInRange(buy({ range: 'region', system_id: 30000999 }), context())).toBe(false);
    expect(buyInRange(buy({ range: 'region', system_id: 30000144 }), context({ regionOf: () => undefined }))).toBe(
      undefined,
    );
  });

  it('N 跳：跳数 ≤ N 在范围内，> N 在范围外，未知不标', () => {
    expect(buyInRange(buy({ range: '1', system_id: 30000144 }), context())).toBe(true);
    expect(buyInRange(buy({ range: '2', system_id: 30000145 }), context())).toBe(false);
    expect(buyInRange(buy({ range: '3', system_id: 30000145 }), context())).toBe(true);
    expect(buyInRange(buy({ range: '5', system_id: 30000777 }), context())).toBeUndefined();
    expect(buyInRange(buy({ range: '0', system_id: HERE }), context())).toBe(true);
  });

  it('缺少范围或星系的订单不判断', () => {
    expect(buyInRange(buy({ range: undefined }), context())).toBeUndefined();
    expect(buyInRange(buy({ range: 'station', system_id: undefined }), context())).toBeUndefined();
    expect(buyInRange(buy({ range: 'bogus' }), context())).toBeUndefined();
  });

  it('markOrder 把范围内标淡绿、范围外标淡红', () => {
    expect(markOrder(buy({ range: 'solarsystem' }), context()).tone).toBe('near');
    expect(markOrder(buy({ range: 'solarsystem', system_id: 30000144 }), context())).toEqual({
      onPath: true,
      tone: 'far',
    });
  });
});

describe('systemsNeedingRoute', () => {
  const buy = (system: number, range: string) => order({ is_buy_order: true, system_id: system, range });

  it('只含 N 跳范围、不在当前星系的买单星系，去重并受上限限制', () => {
    const orders = [
      buy(1, '5'),
      buy(1, '10'),
      buy(HERE, '5'),
      buy(2, 'region'),
      buy(3, 'station'),
      order({ system_id: 4 }),
      buy(5, '1'),
      buy(6, '1'),
    ];
    expect(systemsNeedingRoute(orders, HERE, 10)).toEqual([1, 5, 6]);
    expect(systemsNeedingRoute(orders, HERE, 2)).toEqual([1, 5]);
  });
});

describe('其他', () => {
  it('rangeJumps / routeJumps', () => {
    expect(rangeJumps('12')).toBe(12);
    expect(rangeJumps('region')).toBeUndefined();
    expect(rangeJumps(undefined)).toBeUndefined();
    expect(routeJumps([1, 2, 3])).toBe(2);
    expect(routeJumps([1])).toBe(0);
    expect(routeJumps([])).toBe(0);
  });
});

describe('splitLocation', () => {
  it('站名以星系名开头时拆出星系名', () => {
    expect(splitLocation('Jita IV - Moon 4 - Caldari Navy Assembly Plant', ['吉他', 'Jita'])).toBe('Jita');
    expect(splitLocation('Jita', ['Jita'])).toBe('Jita');
    expect(splitLocation('Jita - Some Structure', ['Jita'])).toBe('Jita');
  });

  it('不匹配或星系名只是前缀的一部分时不拆', () => {
    expect(splitLocation('Jitani IV', ['Jita'])).toBeUndefined();
    expect(splitLocation('Perimeter - Tranquility', ['Jita'])).toBeUndefined();
    expect(splitLocation('Jita IV', [undefined])).toBeUndefined();
  });
});
