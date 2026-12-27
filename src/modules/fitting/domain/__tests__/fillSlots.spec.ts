import { describe, expect, it } from 'vitest';
import type { Fit, Violation } from '@eveshipfit/dogma-engine';
import { planFill } from '../fillSlots';
import type { FitItem } from '../model';

const gun = {
  type_id: 1,
  slot: { type: 'high', index: 1 },
  state: 'active',
  charge: { type_id: 2 },
  weaponGroup: 1,
} as unknown as FitItem;
const fit = { ship: { type_id: 587 }, items: [gun] } as unknown as Fit;

const limit = (turrets: number) => async (candidate: Fit) =>
  candidate.items.length > turrets
    ? [{ rule: { type: 'slots', slot: 'turret', used: candidate.items.length } } as Violation]
    : [{ rule: { type: 'resource', resource: 'cpu' } } as unknown as Violation];

describe('planFill', () => {
  it('填到挂点上限为止，资源超出不算；带弹药，不带分组', async () => {
    const plan = await planFill(fit, 'high', gun, 8, limit(3));
    expect(plan.added).toBe(2);
    expect(plan.fit.items.map((item) => ('index' in item.slot ? item.slot.index : -1))).toEqual([
      1, 0, 2,
    ]);
    expect(plan.fit.items[1]).toMatchObject({ type_id: 1, charge: { type_id: 2 } });
    expect((plan.fit.items[1] as { weaponGroup?: number }).weaponGroup).toBeUndefined();
  });

  it('没有限制时填到槽位用完', async () => {
    expect((await planFill(fit, 'high', gun, 4, async () => [])).added).toBe(3);
  });

  it('只能装一个的装备一件也加不上', async () => {
    const one = async (candidate: Fit) =>
      candidate.items.length > 1
        ? [{ rule: { type: 'max_group', used: 2, allowed: 1 } } as unknown as Violation]
        : [];
    expect((await planFill(fit, 'high', gun, 8, one)).added).toBe(0);
  });
});
