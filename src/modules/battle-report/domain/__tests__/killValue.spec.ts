import { describe, expect, it } from 'vitest';
import { normalizeKills } from '../normalize';
import { estimateKillValue, estimateShipValue, needsEstimate, setKillPrices } from '../killValue';
import type { BattleKillmail } from '../types';

const kill = (
  id: number,
  ship: number,
  extra: { totalValue?: number; items?: { typeID: number; quantity: number }[] } = {},
): BattleKillmail => ({
  killmailID: id,
  hash: '',
  time: '2026-12-07T10:00:00Z',
  solarSystemID: 1,
  zkb:
    extra.totalValue === undefined
      ? undefined
      : { totalValue: extra.totalValue, points: 1, npc: false, solo: false, awox: false, labels: [] },
  items: extra.items,
  victim: { shipTypeID: ship, damageTaken: 1 },
  attackers: [],
});

describe('击杀的 ISK 估价', () => {
  it('有物品清单时按 舰体 + 全部物品 × 价格 算，优先于 zKill 的总价', () => {
    setKillPrices(new Map([[587, 400_000], [34, 5], [3300, 1_000]]));
    const [value] = normalizeKills([
      kill(1, 587, {
        totalValue: 9_000_000,
        items: [
          { typeID: 34, quantity: 1000 },
          { typeID: 3300, quantity: 2 },
        ],
      }),
    ]);
    expect(value?.iskValue).toBe(400_000 + 5_000 + 2_000);
  });

  it('没有物品清单：用 zKill 总价；两者都没有就用舰体平均价，再没有是 0', () => {
    setKillPrices(new Map([[587, 400_000]]));
    const [withZkb, hullOnly, unknown] = normalizeKills([kill(1, 587, { totalValue: 9_000_000 }), kill(2, 587), kill(3, 999)]);
    expect(withZkb?.iskValue).toBe(9_000_000);
    expect(hullOnly?.iskValue).toBe(400_000);
    expect(unknown?.iskValue).toBe(0);
    expect(estimateShipValue(587)).toBe(400_000);
  });

  it('价格取不到（算出来是 0）时退回 zKill 的总价', () => {
    setKillPrices(new Map());
    const [value] = normalizeKills([kill(1, 587, { totalValue: 123, items: [{ typeID: 34, quantity: 1 }] })]);
    expect(estimateKillValue(kill(1, 587, { items: [{ typeID: 34, quantity: 1 }] }))).toBeUndefined();
    expect(value?.iskValue).toBe(123);
  });

  it('有清单或缺 zkb 的窗口才需要去取价格', () => {
    expect(needsEstimate([kill(1, 1, { totalValue: 5 })])).toBe(false);
    expect(needsEstimate([kill(1, 1, { totalValue: 5 }), kill(2, 1)])).toBe(true);
    expect(needsEstimate([kill(1, 1, { totalValue: 5, items: [] })])).toBe(true);
  });

  it('调用方仍可以自己给舰体估价函数', () => {
    setKillPrices(new Map());
    const [estimated] = normalizeKills([kill(2, 587)], () => 7);
    expect(estimated?.iskValue).toBe(7);
  });
});
