import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import { fitChanges } from '../fitChanges';
import { swapSlots } from '../model';

const module = (index: number, type_id: number, extra = {}) => ({
  slot: { type: 'high', index },
  type_id,
  state: 'active',
  ...extra,
});
const fit = (items: object[], ship = 1) => ({ ship: { type_id: ship }, items }) as unknown as Fit;

describe('两步之间改了什么', () => {
  it('装上、卸下、换船；相同的合并', () => {
    expect(fitChanges(fit([module(0, 10)]), fit([module(0, 11), module(1, 11)], 2))).toEqual([
      { kind: 'ship', typeID: 2 },
      { kind: 'remove', typeID: 10, count: 1 },
      { kind: 'add', typeID: 11, count: 2 },
    ]);
  });

  it('移动和交换槽位不算装卸', () => {
    const before = fit([module(0, 10), module(1, 11)]);
    expect(fitChanges(before, swapSlots(before, 'high', 0, 'high', 1))).toEqual([
      { kind: 'move', typeID: 10, count: 1 },
      { kind: 'move', typeID: 11, count: 1 },
    ]);
    expect(fitChanges(before, swapSlots(before, 'high', 0, 'high', 5))).toEqual([
      { kind: 'move', typeID: 10, count: 1 },
    ]);
  });

  it('弹药、状态、分组', () => {
    const guns = (extra: object) => fit([module(0, 10, extra), module(1, 10, extra)]);
    expect(
      fitChanges(guns({}), guns({ charge: { type_id: 20 }, state: 'overload', weaponGroup: 1 })),
    ).toEqual([
      { kind: 'charge', typeID: 10, count: 2, from: undefined, to: 20 },
      { kind: 'state', typeID: 10, count: 2, from: 'active', to: 'overload' },
    ]);
    expect(fitChanges(guns({}), guns({ weaponGroup: 1 }))).toEqual([{ kind: 'groups' }]);
  });

  it('各舱按数量差', () => {
    const bay = (quantity: number) =>
      fit([{ slot: { type: 'cargo' }, type_id: 30, quantity, state: 'online' }]);
    expect(fitChanges(bay(5), bay(2))).toEqual([
      { kind: 'remove', typeID: 30, count: 3, bay: 'cargo' },
    ]);
    expect(fitChanges(bay(5), bay(5))).toEqual([]);
  });
});
