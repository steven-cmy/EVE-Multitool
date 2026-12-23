import { describe, expect, it } from 'vitest';
import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import {
  cargoToDrones,
  cargoToFighters,
  loadFromCargo,
  removeStack,
  stackQuantity,
  stackToCargo,
  swapOutToCargo,
  takeCargo,
} from '../bayDrag';
import { droneKey } from '../model';

const fitOf = (...items: FitItem[]): Fit => ({ ship: { type_id: 587 }, items });
const cargo = (type_id: number, quantity: number): FitItem => ({
  type_id,
  slot: { type: 'cargo' },
  quantity,
  state: 'offline',
});
const drone = (type_id: number, quantity: number): FitItem => ({
  type_id,
  slot: { type: 'drone_bay' },
  quantity,
  state: 'online',
});
const high = (index: number, type_id: number, charge?: number): FitItem => ({
  type_id,
  slot: { type: 'high', index },
  state: 'active',
  ...(charge ? { charge: { type_id: charge } } : {}),
});
const cargoOf = (fit: Fit) =>
  Object.fromEntries(
    fit.items.filter((i) => i.slot.type === 'cargo').map((i) => [i.type_id, i.quantity]),
  );

describe('各舱之间移动', () => {
  it('货柜和无人机舱之间整叠移动，同类型合并', () => {
    const there = cargoToDrones(fitOf(cargo(1, 5), drone(1, 2), cargo(2, 1)), 1);
    expect(stackQuantity(there, { bay: 'drones', typeID: 1, key: '1' })).toBe(7);
    expect(cargoOf(there)).toEqual({ 2: 1 });
    const back = stackToCargo(there, { bay: 'drones', typeID: 1, key: '1' });
    expect(cargoOf(back)).toEqual({ 1: 7, 2: 1 });
    expect(back.items.some((i) => i.slot.type === 'drone_bay')).toBe(false);
  });

  it('普通无人机移进去时不并入同类型的突变无人机', () => {
    const mutated = {
      ...drone(1, 1),
      mutation: { base: 9, mutaplasmid: 8, attributes: { 64: 2 } },
    } as unknown as FitItem;
    const next = cargoToDrones(fitOf(mutated, cargo(1, 3)), 1);
    expect(stackQuantity(next, { bay: 'drones', typeID: 1, key: '1' })).toBe(3);
    expect(stackQuantity(next, { bay: 'drones', typeID: 1, key: droneKey(mutated) })).toBe(1);
  });

  it('舰载机整叠来回移动', () => {
    const there = cargoToFighters(fitOf(cargo(3, 9)), 3);
    expect(stackQuantity(there, { bay: 'fighters', typeID: 3 })).toBe(9);
    expect(cargoOf(stackToCargo(there, { bay: 'fighters', typeID: 3 }))).toEqual({ 3: 9 });
  });

  it('激活的脑插移到货柜后只剩货柜里的一件', () => {
    const fit = fitOf({ type_id: 7, slot: { type: 'implant', index: 6 }, state: 'active' });
    const next = stackToCargo(fit, {
      bay: 'implants',
      typeID: 7,
      slot: { kind: 'implant', index: 6 },
    });
    expect(next.items).toHaveLength(1);
    expect(cargoOf(next)).toEqual({ 7: 1 });
  });

  it('删除去掉整叠，不动别的', () => {
    expect(cargoOf(removeStack(fitOf(cargo(1, 50), cargo(2, 3)), { bay: 'cargo', typeID: 1 }))).toEqual(
      { 2: 3 },
    );
  });
});

describe('从货柜装备和上弹', () => {
  it('只拿走需要的数量，拿完去掉这一叠', () => {
    expect(cargoOf(takeCargo(fitOf(cargo(1, 3)), 1, 1))).toEqual({ 1: 2 });
    expect(cargoOf(takeCargo(fitOf(cargo(1, 1)), 1, 1))).toEqual({});
  });

  it('换下来的装备和弹药放回货柜', () => {
    expect(cargoOf(swapOutToCargo(fitOf(high(0, 10, 20)), 'high', 0, 40))).toEqual({ 10: 1, 20: 40 });
  });

  it('按顺序上弹直到用完，换下的弹药放回货柜', () => {
    const fit = fitOf(high(0, 10, 20), high(1, 10), high(2, 10), cargo(21, 50));
    const target = (index: number, returned = 0) => ({ kind: 'high' as const, index, count: 40, returned });
    const result = loadFromCargo(fit, 21, [target(0, 40), target(1), target(2)]);
    expect(result).toMatchObject({ used: 50, loaded: 2 });
    expect(cargoOf(result.fit)).toEqual({ 20: 40 });
    expect(
      result.fit.items.filter((i) => i.slot.type === 'high').map((i) => i.charge?.type_id),
    ).toEqual([21, 21, undefined]);
  });
});
