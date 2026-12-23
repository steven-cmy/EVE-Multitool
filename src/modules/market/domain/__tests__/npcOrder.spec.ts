import { describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { locationScope } from '../orderScope';
import { isNpcOrder } from '../npcOrder';

const base: MarketOrder = {
  is_buy_order: false,
  price: 1,
  volume_remain: 1,
  location_id: 60003760,
  type_id: 34,
};

describe('NPC 常驻单', () => {
  it('有效期超过玩家上限 90 天的是 NPC 单，和挂了多久无关', () => {
    expect(isNpcOrder({ ...base, issued: '2026-12-15T00:00:00Z', duration: 365 })).toBe(true);
    expect(isNpcOrder({ ...base, duration: 365, snapshot: true })).toBe(true);
    expect(isNpcOrder({ ...base, issued: '2026-12-01T00:00:00Z', duration: 90 })).toBe(false);
    // 过期后还留在缓存或快照里的玩家单不能算成 NPC
    expect(isNpcOrder({ ...base, issued: '2024-01-01T00:00:00Z', duration: 90 })).toBe(false);
    expect(isNpcOrder(base)).toBe(false);
  });

  it('合同行不算', () => {
    const contract = { id: 1, isCopy: false, expires: '2027-12-01T00:00:00Z', snapshotAt: 0 };
    expect(isNpcOrder({ ...base, duration: 365, contract })).toBe(false);
  });
});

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
