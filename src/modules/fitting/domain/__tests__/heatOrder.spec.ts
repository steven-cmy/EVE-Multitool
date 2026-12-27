import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import {
  bestOrder,
  burnoutTimes,
  heatLoads,
  reorderRack,
  type HeatPriority,
  type HeatSlot,
} from '../heatOrder';

const hot = (damage: number, priority: HeatPriority = 'high'): HeatSlot => ({
  overheat: true,
  priority,
  heat: { damage, absorption: 0.02, cycle: 5, hp: 40 },
});
const cold = (priority: HeatPriority = 'low'): HeatSlot => ({
  overheat: false,
  priority,
  heat: { damage: 0, absorption: 0, cycle: 0, hp: 40 },
});

describe('heatLoads', () => {
  it('按间隔槽数衰减，只有超载的装备造成伤害', () => {
    // 5 点 / 5 秒 / 40 结构值 = 0.025，每隔一格减半（EVE University Wiki 的 Enyo 例子同样是 1 / 0.5 / 0.25）
    expect(heatLoads([hot(5), cold(), cold()], 0.5)).toEqual([0.025, 0.0125, 0.00625]);
    expect(heatLoads([cold(), undefined, cold()], 0.5)).toEqual([0, 0, 0]);
  });
});

describe('burnoutTimes', () => {
  it('热量按 1 − e^(−rt) 累积，积分到结构值耗尽', () => {
    const [time] = burnoutTimes([hot(5)], 0.5, 1, 11 / 14);
    const damage = (11 / 14) * (time! - (1 - Math.exp(-0.02 * time!)) / 0.02);
    expect(damage).toBeCloseTo(40, 6);
  });

  it('没有超载时不会烧毁，空槽也不会', () => {
    expect(burnoutTimes([cold(), undefined], 0.5, 1, 1)).toEqual([Infinity, Infinity]);
    expect(burnoutTimes([hot(5), undefined], 0.5, 1, 1)[1]).toBe(Infinity);
  });
});

describe('bestOrder', () => {
  it('把不超载的装备和空槽隔在超载的装备之间', () => {
    const slots = [hot(5), hot(5), cold(), undefined, hot(5)];
    const order = bestOrder(slots, 0.7);
    expect(order.map((from) => Boolean(slots[from]?.overheat))).toEqual([
      true,
      false,
      true,
      false,
      true,
    ]);
  });

  it('优先级高的离热源更远', () => {
    // 只有第一件超载；中优先级的应该换到最远处
    const slots = [hot(5), cold('normal'), cold('low'), cold('low')];
    const order = bestOrder(slots, 0.6);
    expect(Math.abs(order.indexOf(0) - order.indexOf(1))).toBe(3);
  });

  it('同一级里分量大的放在受损更慢的位置', () => {
    // 三件一样的超载装备挤在一起：中间那件受损最快，分量最大的应该在两端
    const slots = [1, 4, 2].map((weight) => ({ ...hot(5), weight }));
    expect(bestOrder(slots, 0.5).indexOf(1)).not.toBe(1);
    expect(bestOrder([hot(5), hot(5), hot(5)], 0.5)).toEqual([0, 1, 2]);
  });

  it('已经最好、镜像一样好、没有超载时都不动', () => {
    expect(bestOrder([hot(5), cold(), hot(5)], 0.5)).toEqual([0, 1, 2]);
    expect(bestOrder([hot(5), cold(), hot(8)], 0.5)).toEqual([0, 1, 2]);
    expect(bestOrder([cold(), undefined, cold()], 0.5)).toEqual([0, 1, 2]);
  });

  it('和逐一枚举的结果一样好', () => {
    const slots = [hot(3), hot(9), cold(), hot(5), undefined, cold('high')];
    const cost = (order: number[]) => {
      const arranged = order.map((from) => slots[from]);
      return heatLoads(arranged, 0.76).reduce(
        (sum, load, at) => (arranged[at]?.priority === 'high' ? sum + load ** 2 : sum),
        0,
      );
    };
    const permute = (rest: number[]): number[][] =>
      rest.length === 0
        ? [[]]
        : rest.flatMap((value) =>
            permute(rest.filter((other) => other !== value)).map((tail) => [value, ...tail]),
          );
    const least = Math.min(...permute([0, 1, 2, 3, 4, 5]).map(cost));
    const order = bestOrder(slots, 0.76);
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(cost(order)).toBeCloseTo(least, 12);
  });

  it('8 个各不相同的槽位也能很快算完', () => {
    const slots = Array.from({ length: 8 }, (_, index) => hot(index + 1));
    const started = performance.now();
    bestOrder(slots, 0.82);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('reorderRack', () => {
  it('只改这一排的槽位序号，弹药、状态和突变原样保留', () => {
    const fit = {
      ship: { type_id: 587 },
      items: [
        { type_id: 1, slot: { type: 'high', index: 0 }, state: 'overload', charge: { type_id: 9 } },
        { type_id: 2, slot: { type: 'high', index: 1 }, state: 'offline' },
        { type_id: 3, slot: { type: 'low', index: 0 }, state: 'online' },
      ],
    } as unknown as Fit;
    const next = reorderRack(fit, 'high', [1, 2, 0]);
    expect(next.items).toEqual([
      { ...fit.items[0], slot: { type: 'high', index: 2 } },
      { ...fit.items[1], slot: { type: 'high', index: 0 } },
      fit.items[2],
    ]);
  });
});
