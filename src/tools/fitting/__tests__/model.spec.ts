import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import {
  addCargo,
  addDrone,
  addFighter,
  cargoStacks,
  chargeFits,
  clearSlot,
  droneStacks,
  fighterStacks,
  firstEmptyIndex,
  fitsEqual,
  implantItems,
  itemAt,
  nextState,
  setBooster,
  setCargoQuantity,
  setCharge,
  setDroneQuantity,
  setImplant,
  setModule,
  setShip,
  setState,
  isTemplateAbyssal,
  stripOffline,
  stripTemplateAbyssal,
  templateAbyssalSlots,
  toEft,
} from '../model';

const base = (): Fit => ({ ship: { type_id: 587 }, items: [] }) as Fit;
const names: Record<number, string> = {
  587: 'Rifter',
  1: 'Mod A',
  2: 'Mod B',
  3: 'Charge C',
  4: 'Hobgoblin I',
  5: 'Rig R',
};
const nameOf = (id: number) => names[id] ?? String(id);

describe('fitting model', () => {
  it('setModule 替换同一槽位且不改原对象', () => {
    const fit = base();
    const a = setModule(fit, 'high', 0, 1);
    const b = setModule(a, 'high', 0, 2);
    expect(fit.items).toHaveLength(0);
    expect(b.items).toHaveLength(1);
    expect(itemAt(b, 'high', 0)?.type_id).toBe(2);
  });

  it('中槽 slot.type 用 medium（不是 mid）', () => {
    const fit = setModule(base(), 'medium', 1, 1);
    expect(fit.items[0]?.slot).toEqual({ type: 'medium', index: 1 });
  });

  it('firstEmptyIndex 找到第一个空位，满了返回 -1', () => {
    let fit = setModule(base(), 'low', 0, 1);
    fit = setModule(fit, 'low', 2, 2);
    expect(firstEmptyIndex(fit, 'low', 3)).toBe(1);
    fit = setModule(fit, 'low', 1, 1);
    expect(firstEmptyIndex(fit, 'low', 3)).toBe(-1);
  });

  it('状态与弹药', () => {
    let fit = setModule(base(), 'high', 0, 1);
    fit = setCharge(fit, 'high', 0, 3);
    expect(itemAt(fit, 'high', 0)?.charge?.type_id).toBe(3);
    fit = setState(fit, 'high', 0, 'offline');
    expect(itemAt(fit, 'high', 0)?.state).toBe('offline');
    fit = setCharge(fit, 'high', 0, undefined);
    expect(itemAt(fit, 'high', 0)?.charge).toBeUndefined();
    expect(nextState('overload')).toBe('offline');
    expect(nextState('offline')).toBe('online');
  });

  it('换舰船保留无人机，清掉槽位装备', () => {
    let fit = setModule(base(), 'high', 0, 1);
    fit = addDrone(fit, 4);
    const next = setShip(fit, 600);
    expect(next.ship.type_id).toBe(600);
    expect(next.items.map((item) => item.type_id)).toEqual([4]);
  });

  it('fitsEqual 只比较数据，相等的复制品也算相同', () => {
    const fit = setModule(base(), 'high', 0, 1);
    expect(fitsEqual(fit, JSON.parse(JSON.stringify(fit)) as Fit)).toBe(true);
    expect(fitsEqual(fit, setState(fit, 'high', 0, 'offline'))).toBe(false);
  });

  it('stripOffline 只移除离线装备，不修改原对象', () => {
    let fit = setModule(base(), 'high', 0, 1);
    fit = setModule(fit, 'high', 1, 2);
    fit = setState(fit, 'high', 0, 'offline');
    const stripped = stripOffline(fit);
    expect(fit.items).toHaveLength(2);
    expect(stripped.items).toHaveLength(1);
    expect(stripped.items[0]?.type_id).toBe(2);
    expect(stripOffline(base())).toEqual(base());
  });

  describe('没有随机属性值的深渊装备', () => {
    const abyssal = new Set([1]);

    it('模板数值的深渊装备无效，有突变属性的有效', () => {
      let fit = setModule(base(), 'high', 0, 1);
      fit = setModule(fit, 'high', 1, 1);
      fit = setModule(fit, 'low', 0, 2);
      fit = {
        ...fit,
        items: fit.items.map((item) =>
          item.slot.type === 'high' && 'index' in item.slot && item.slot.index === 1
            ? { ...item, mutation: { base: 9, attributes: { 204: 0.9 } } }
            : item,
        ),
      } as Fit;
      const [first, second, third] = [
        itemAt(fit, 'high', 0)!,
        itemAt(fit, 'high', 1)!,
        itemAt(fit, 'low', 0)!,
      ];
      expect(isTemplateAbyssal(first, abyssal)).toBe(true);
      expect(isTemplateAbyssal(second, abyssal)).toBe(false);
      expect(isTemplateAbyssal(third, abyssal)).toBe(false);
      expect([...templateAbyssalSlots(fit, abyssal)]).toEqual(['high-0']);
    });

    it('空的突变属性也算模板；计算用装配去掉它们且不改原对象', () => {
      let fit = setModule(base(), 'high', 0, 1);
      fit = setModule(fit, 'low', 0, 2);
      const withEmpty = {
        ...fit,
        items: fit.items.map((item) =>
          item.type_id === 1 ? { ...item, mutation: { base: 9, attributes: {} } } : item,
        ),
      } as Fit;
      expect(templateAbyssalSlots(withEmpty, abyssal).size).toBe(1);
      const stripped = stripTemplateAbyssal(fit, abyssal);
      expect(stripped.items.map((item) => item.type_id)).toEqual([2]);
      expect(fit.items).toHaveLength(2);
      expect(stripTemplateAbyssal(fit, new Set())).toBe(fit);
    });
  });

  it('脑插每槽一个，替换时旧脑插进入货柜', () => {
    let fit = setImplant(base(), 1, 1);
    fit = setImplant(fit, 1, 2);
    expect(implantItems(fit).map((item) => item.type_id)).toEqual([2]);
    expect(cargoStacks(fit)).toEqual([{ typeID: 1, quantity: 1 }]);
  });

  it('增效剂每槽一个且默认生效，替换时旧件进入货柜', () => {
    let fit = setBooster(base(), 2, 1);
    expect(fit.items.find((item) => item.slot.type === 'booster')?.state).toBe('active');
    fit = setBooster(fit, 2, 2);
    const boosters = fit.items.filter((item) => item.slot.type === 'booster');
    expect(boosters).toHaveLength(1);
    expect(boosters[0]?.type_id).toBe(2);
    expect(cargoStacks(fit)).toEqual([{ typeID: 1, quantity: 1 }]);
  });

  it('货柜/舰载机/无人机数量合并与夹取', () => {
    let fit = addCargo(base(), 1, 5);
    fit = addCargo(fit, 1, 2);
    expect(cargoStacks(fit)).toEqual([{ typeID: 1, quantity: 7 }]);
    fit = setCargoQuantity(fit, 1, 3);
    expect(cargoStacks(fit)).toEqual([{ typeID: 1, quantity: 3 }]);

    fit = addFighter(fit, 4, 2);
    fit = addFighter(fit, 4, 3);
    expect(fighterStacks(fit)).toEqual([{ typeID: 4, quantity: 5 }]);

    fit = addDrone(fit, 3);
    fit = setDroneQuantity(fit, 3, 4);
    expect(droneStacks(fit)).toEqual([{ typeID: 3, quantity: 4 }]);
  });

  it('同一种无人机累加数量', () => {
    const fit = addDrone(addDrone(base(), 4), 4);
    expect(fit.items).toHaveLength(1);
    expect(fit.items[0]?.quantity).toBe(2);
  });

  it('chargeFits：按弹药组和尺寸判断', () => {
    const module = {
      attributes: new Map([
        [604, 85],
        [605, 86],
        [128, 2],
      ]),
    };
    expect(chargeFits(module, { groupID: 85, size: 2 })).toBe(true);
    expect(chargeFits(module, { groupID: 85, size: 3 })).toBe(false);
    expect(chargeFits(module, { groupID: 99 })).toBe(false);
  });

  it('chargeFits：第四、第五个弹药组属性（609/610）也要识别，如 T2 巡航导弹 656', () => {
    const launcher = {
      attributes: new Map([
        [604, 386],
        [605, 396],
        [609, 656],
      ]),
    };
    expect(chargeFits(launcher, { groupID: 656 })).toBe(true);
    expect(chargeFits({ attributes: new Map([[610, 77]]) }, { groupID: 77 })).toBe(true);
    // 607/608 不是弹药组属性
    expect(chargeFits({ attributes: new Map([[607, 5]]) }, { groupID: 5 })).toBe(false);
  });

  it('toEft：空位写成 [Empty … slot]，离线加 /OFFLINE，弹药跟在后面', () => {
    let fit = setModule(base(), 'high', 0, 1);
    fit = setCharge(fit, 'high', 0, 3);
    fit = setModule(fit, 'low', 1, 2);
    fit = setState(fit, 'low', 1, 'offline');
    fit = addDrone(fit, 4);
    fit = setModule(fit, 'rig', 0, 5);
    const text = toEft(fit, 'Test', nameOf);
    expect(text).toBe(
      [
        '[Rifter, Test]',
        '',
        '[Empty Low slot]',
        'Mod B /OFFLINE',
        '',
        'Mod A, Charge C',
        '',
        'Rig R',
        '',
        'Hobgoblin I x1',
        '',
      ].join('\n'),
    );
  });

  it('clearSlot 移除装备', () => {
    const fit = clearSlot(setModule(base(), 'high', 0, 1), 'high', 0);
    expect(fit.items).toHaveLength(0);
  });
});
