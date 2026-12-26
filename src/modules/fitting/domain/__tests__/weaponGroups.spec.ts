import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import {
  applyGroups,
  canGroup,
  encodeGroups,
  expandSlots,
  groupAll,
  groupOf,
  groupSlots,
  normalizeGroups,
  ungroupAll,
} from '../weaponGroups';

const gun = (index: number, type_id = 484, charge?: number) => ({
  slot: { type: 'high' as const, index },
  type_id,
  state: 'active' as const,
  ...(charge ? { charge: { type_id: charge } } : {}),
});
const fit = (...items: Fit['items']): Fit => ({ ship: { type_id: 587 }, items });
const groups = (value: Fit) => value.items.map(groupOf);
const weapons = new Set([484, 485]);

describe('weaponGroups', () => {
  const base = fit(gun(0), gun(1), gun(2, 485), gun(3, 484, 193), gun(4, 485), gun(5, 999));

  it('只把同型号同弹药的武器分到一组', () => {
    const grouped = groupAll(base, weapons);
    expect(groups(grouped)).toEqual([1, 1, 2, undefined, 2, undefined]);
    expect(canGroup(base, weapons)).toBe(true);
    expect(canGroup(grouped, weapons)).toBe(false);
    expect(groups(ungroupAll(grouped))).toEqual(Array(6).fill(undefined));
  });

  it('组内按一个装备找槽位', () => {
    const grouped = groupAll(base, weapons);
    expect(groupSlots(grouped, 'high', 4).map((slot) => slot.index)).toEqual([2, 4]);
    expect(groupSlots(grouped, 'high', 5).map((slot) => slot.index)).toEqual([5]);
    expect(expandSlots(grouped, [{ kind: 'high', index: 1 }])).toHaveLength(2);
  });

  it('弹药不同的退出分组，只剩一件的组解散', () => {
    const grouped = groupAll(base, weapons);
    const changed = {
      ...grouped,
      items: grouped.items.map((item, i) => (i === 1 ? { ...item, charge: { type_id: 1 } } : item)),
    };
    expect(groups(normalizeGroups(changed))).toEqual([
      undefined,
      undefined,
      1,
      undefined,
      1,
      undefined,
    ]);
  });

  it('分享链接参数可以还原，坏数据忽略', () => {
    const grouped = groupAll(base, weapons);
    expect(encodeGroups(grouped)).toBe('0.1~2.4');
    expect(groups(applyGroups(base, '0.1~2.4'))).toEqual(groups(grouped));
    expect(applyGroups(base, 'abc')).toBe(base);
    expect(groups(applyGroups(base, '0.3~9.9'))).toEqual(Array(6).fill(undefined));
  });
});
