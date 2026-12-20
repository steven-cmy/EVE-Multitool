// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { LpOffer } from '@/core/backend/loyalty';
import { mergeLpOffers } from '../lpOffers';

const offer = (corporationId: number, extra: Partial<LpOffer> = {}): LpOffer => ({
  offerId: 1,
  corporationId,
  quantity: 5000,
  lpCost: 5500,
  iskCost: 5_500_000,
  akCost: 0,
  requiredItems: [
    { typeId: 2506, quantity: 5000 },
    { typeId: 34, quantity: 1 },
  ],
  ...extra,
});

describe('mergeLpOffers', () => {
  it('条件相同的兑换合并成一行，要求物品的顺序不同也算相同', () => {
    const rows = mergeLpOffers([
      offer(1),
      offer(2, { offerId: 9, requiredItems: [...offer(2).requiredItems].reverse() }),
      offer(1),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.corporationIds).toEqual([1, 2]);
  });

  it('任一条件不同就分行，按 LP 再按 ISK 升序', () => {
    const rows = mergeLpOffers([
      offer(1, { lpCost: 6000 }),
      offer(2, { iskCost: 9_000_000 }),
      offer(3),
      offer(4, { quantity: 100 }),
      offer(5, { akCost: 5 }),
      offer(6, { requiredItems: [] }),
    ]);
    expect(rows).toHaveLength(6);
    expect(rows.map((row) => row.lpCost)).toEqual([5500, 5500, 5500, 5500, 5500, 6000]);
    expect(rows[4]!.iskCost).toBe(9_000_000);
  });
});
