import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeKills } from '../normalize';
import {
  ensureKillValues,
  estimateKillValue,
  estimateShipValue,
  killValueSource,
  needsEstimate,
  setKillPrices,
} from '../killValue';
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

const items = [
  { typeID: 34, quantity: 1000 },
  { typeID: 3300, quantity: 2 },
];
const prices = () =>
  setKillPrices(new Map([[587, 400_000], [34, 5], [3300, 1_000]]), new Map([[587, 300_000]]));

const batch = vi.fn(async (_location: unknown, types: number[]) => {
  return new Map(types.map((id) => [id, { sell: { best: 1 }, buy: { best: 0 } }]));
});
vi.mock('@/core/capabilities/prices', () => ({
  getMarketSource: () => ({ capabilities: { batchStats: true } }),
  getReferencePrices: async () => new Map(),
  getMarketStatsBatch: (location: unknown, types: number[]) => batch(location, types),
}));

describe('击杀的 ISK 估价', () => {
  beforeEach(() => {
    batch.mockClear();
  });

  it('有 zkb 时用 zKill 的总价，不管物品价格', () => {
    prices();
    const [value] = normalizeKills([kill(1, 587, { totalValue: 9_000_000, items })]);
    expect(value?.iskValue).toBe(9_000_000);
    expect(value?.valueSource).toBe('zkb');
  });

  it('没有 zkb、物品价齐全：舰体加全部物品', () => {
    prices();
    const [value] = normalizeKills([kill(1, 587, { items })]);
    expect(value?.iskValue).toBe(400_000 + 5_000 + 2_000);
    expect(value?.valueSource).toBe('items');
  });

  it('缺一项价或没有清单：按舰体均价，标估算', () => {
    prices();
    const short = kill(1, 587, { items: [...items, { typeID: 999, quantity: 1 }] });
    expect(estimateKillValue(short)).toBeUndefined();
    for (const value of normalizeKills([short, kill(2, 587)])) {
      expect(value.iskValue).toBe(300_000);
      expect(value.valueSource).toBe('estimate');
    }
  });

  it('舰体均价也没有时是 0', () => {
    prices();
    const [value] = normalizeKills([kill(3, 999)]);
    expect(value?.iskValue).toBe(0);
    expect(value?.valueSource).toBe('none');
    expect(killValueSource(kill(3, 999))).toBe('none');
    expect(estimateShipValue(999)).toBe(0);
  });

  it('只给缺 zkb 的击杀查价，查过的不再查', async () => {
    setKillPrices(new Map());
    const mails = [
      kill(1, 587, { totalValue: 5, items: [{ typeID: 34, quantity: 1 }] }),
      kill(2, 588, { items: [{ typeID: 35, quantity: 1 }] }),
    ];
    await ensureKillValues(mails);
    expect(batch.mock.calls.map((call) => call[1])).toEqual([[588, 35]]);
    await ensureKillValues(mails);
    expect(batch).toHaveBeenCalledTimes(1);
  });

  it('全都有 zkb 时不需要估价', () => {
    expect(needsEstimate([kill(1, 1, { totalValue: 5, items: [] })])).toBe(false);
    expect(needsEstimate([kill(1, 1, { totalValue: 5 }), kill(2, 1)])).toBe(true);
  });

  it('调用方仍可以自己给舰体估价函数', () => {
    setKillPrices(new Map());
    const [estimated] = normalizeKills([kill(2, 587)], () => 7);
    expect(estimated?.iskValue).toBe(7);
    expect(estimated?.valueSource).toBe('estimate');
  });
});
