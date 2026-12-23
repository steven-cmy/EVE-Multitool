import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import { describe, expect, it } from 'vitest';
import { NO_EXPORT_DETAILS } from '../exportDetails';
import { buildFittingXml } from '../formats';
import { cargoStacks, toEft } from '../model';
import {
  activatePodItem,
  boosterItems,
  deactivatePodItem,
  implantItems,
  removePodItem,
  settlePod,
  type PodSlots,
} from '../pod';

/** 1、2 同为 1 号脑插；7 是 7 号脑插；31、32 同为 1 号增效剂 */
const slots: PodSlots = new Map([
  [1, { kind: 'implant', index: 1 }],
  [2, { kind: 'implant', index: 1 }],
  [7, { kind: 'implant', index: 7 }],
  [31, { kind: 'booster', index: 1 }],
  [32, { kind: 'booster', index: 1 }],
]);
const fitOf = (...items: FitItem[]): Fit => ({ ship: { type_id: 587 }, items }) as Fit;
const cargo = (type_id: number, quantity = 1): FitItem => ({
  type_id,
  slot: { type: 'cargo' },
  quantity,
  state: 'offline',
});
const active = (type_id: number, type: 'implant' | 'booster', index: number): FitItem => ({
  type_id,
  slot: { type, index },
  state: 'active',
});
const pod = (fit: Fit) =>
  [...implantItems(fit), ...boosterItems(fit)].map((item) => [
    item.type_id,
    'index' in item.slot ? item.slot.index : 0,
  ]);
const count = (text: string, name: string) => text.split(name).length - 1;

describe('settlePod', () => {
  it('导入时货柜里的各移一件到空槽，多余的和同槽冲突的留在货柜', () => {
    const fit = settlePod(
      fitOf(cargo(1, 2), cargo(2), cargo(7), cargo(31, 3), cargo(99, 5)),
      slots,
      true,
    );
    expect(pod(fit)).toEqual([
      [1, 1],
      [7, 7],
      [31, 1],
    ]);
    expect(cargoStacks(fit)).toEqual([
      { typeID: 1, quantity: 1 },
      { typeID: 2, quantity: 1 },
      { typeID: 31, quantity: 2 },
      { typeID: 99, quantity: 5 },
    ]);
  });

  it('同一槽位有两件时后一件退回货柜，放错槽位的改正', () => {
    const fit = settlePod(
      fitOf(active(1, 'implant', 1), active(2, 'implant', 1), active(7, 'implant', 3)),
      slots,
    );
    expect(pod(fit)).toEqual([
      [1, 1],
      [7, 7],
    ]);
    expect(cargoStacks(fit)).toEqual([{ typeID: 2, quantity: 1 }]);
  });

  it('不要求激活时货柜不动；没有变化时返回原对象', () => {
    const fit = fitOf(active(1, 'implant', 1), cargo(31));
    expect(settlePod(fit, slots)).toBe(fit);
  });
});

describe('激活 / 停用', () => {
  it('激活从货柜移走一件，停用放回，总数不变', () => {
    const before = fitOf(cargo(31, 3));
    const on = activatePodItem(before, slots, 31);
    expect(pod(on)).toEqual([[31, 1]]);
    expect(cargoStacks(on)).toEqual([{ typeID: 31, quantity: 2 }]);
    const off = deactivatePodItem(on, { kind: 'booster', index: 1 });
    expect(pod(off)).toEqual([]);
    expect(cargoStacks(off)).toEqual([{ typeID: 31, quantity: 3 }]);
  });

  it('货柜里没有就新加；换下的退回货柜；重复激活不变', () => {
    const one = activatePodItem(fitOf(), slots, 1);
    expect(cargoStacks(one)).toEqual([]);
    const two = activatePodItem(one, slots, 2);
    expect(pod(two)).toEqual([[2, 1]]);
    expect(cargoStacks(two)).toEqual([{ typeID: 1, quantity: 1 }]);
    expect(activatePodItem(two, slots, 2)).toEqual(two);
    expect(activatePodItem(two, slots, 99)).toBe(two);
  });

  it('移除不进货柜', () => {
    const fit = removePodItem(fitOf(active(1, 'implant', 1)), { kind: 'implant', index: 1 });
    expect(fit.items).toEqual([]);
  });
});

describe('导出不重复', () => {
  const nameOf = (id: number) => `<${id}>`;
  const fit = activatePodItem(fitOf(cargo(1), cargo(31, 3)), slots, 31);

  it('EFT：激活的写一行，剩下的按货柜数量写', () => {
    const text = toEft(fit, 'a', nameOf);
    expect(text).toContain('\n<31>\n');
    expect(text).toContain('<31> x2');
    expect(count(text, '<1>')).toBe(1);
  });

  it('XML：激活的并进货柜数量，不丢也不多', () => {
    const text = buildFittingXml(fit, 'a', (id) => `T${id}`, NO_EXPORT_DETAILS);
    expect(text).toContain('<hardware slot="cargo" type="T31" qty="3"/>');
    expect(count(text, 'type="T31"')).toBe(1);
  });
});
