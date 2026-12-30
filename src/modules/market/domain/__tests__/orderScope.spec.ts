import { describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { locationScope } from '../orderScope';

const base: MarketOrder = {
  is_buy_order: false,
  price: 1,
  volume_remain: 1,
  location_id: 60003760,
  type_id: 34,
};

describe('地点过滤', () => {
  it('交易中心看空间站，任意星系看星系，星域不过滤', () => {
    const a = { ...base, location_id: 1, system_id: 10 };
    const b = { ...base, location_id: 2, system_id: 10 };
    const c = { ...base, location_id: 3, system_id: 11 };
    expect([a, b, c].filter(locationScope({ stationId: 2 })!)).toEqual([b]);
    expect([a, b, c].filter(locationScope({ systemId: 10 })!)).toEqual([a, b]);
    expect(locationScope({})).toBeUndefined();
  });
});
