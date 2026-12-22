import { describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { locationScope } from '../orderScope';
import { isNpcOrder } from '../npcOrder';

const now = Date.parse('2026-12-20T00:00:00Z');
const base: MarketOrder = {
  is_buy_order: false,
  price: 1,
  volume_remain: 1,
  location_id: 60003760,
  type_id: 34,
};

describe('NPC 常驻单', () => {
  it('到期时间早已过去却还在列表里的是 NPC 的单；玩家的有效单、快照和合同不算', () => {
    expect(isNpcOrder({ ...base, issued: '2024-01-01T00:00:00Z', duration: 90 }, now)).toBe(true);
    expect(isNpcOrder({ ...base, issued: '2026-12-01T00:00:00Z', duration: 90 }, now)).toBe(false);
    // 刚过期不到一天：数据有延迟，不算
    expect(isNpcOrder({ ...base, issued: '2026-09-21T00:00:00Z', duration: 90 }, now)).toBe(false);
    expect(isNpcOrder({ ...base, issued: '2020-01-01T00:00:00Z', duration: 90, snapshot: true }, now)).toBe(false);
    expect(isNpcOrder({ ...base }, now)).toBe(false);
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
