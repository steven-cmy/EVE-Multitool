import { describe, expect, it } from 'vitest';
import { hopFuel, jumpTimers, skilledFuelPerLy, totalWait } from '../jumpCost';

describe('跳跃燃料', () => {
  it('每跳向上取整；两个技能各减一成一级', () => {
    expect(hopFuel(2, 100)).toBe(200);
    expect(hopFuel(2.001, 100)).toBe(201);
    expect(skilledFuelPerLy(1000, 5)).toBe(500);
    expect(skilledFuelPerLy(1000, 5, 5)).toBe(250);
  });
});

describe('跳跃冷却和疲劳', () => {
  it('第一跳：冷却 1 + 光年 分钟，疲劳 10 ×（1 + 光年）分钟', () => {
    expect(jumpTimers([5])).toEqual([{ cooldown: 6, fatigue: 60, wait: 6 }]);
  });
  it('等冷却时疲劳跟着消退，下一跳在剩下的疲劳上再乘；有上限', () => {
    const timers = jumpTimers([5, 5, 5]);
    // 60 − 6 = 54，再跳 5 光年：冷却 max(5.4, 6)，疲劳 54 × 6 = 324 → 300
    expect(timers[1]).toMatchObject({ cooldown: 6, fatigue: 300 });
    expect(timers[2]!.cooldown).toBeCloseTo(29.4);
    expect(timers[2]!.fatigue).toBe(300);
  });
  it('疲劳距离有减免的船按减免后的距离算；最后一跳之后不用等', () => {
    const timers = jumpTimers([10, 10], 0.1);
    expect(timers[0]).toMatchObject({ cooldown: 2, fatigue: 20 });
    expect(totalWait(timers)).toBe(2);
    expect(totalWait([])).toBe(0);
  });
  it('跳跃之间过门用掉的时间从等待里减，疲劳也跟着消退', () => {
    const [first, second] = jumpTimers([5, 5], 1, [4]);
    expect(first).toMatchObject({ cooldown: 6, wait: 2 });
    expect(second!.fatigue).toBe(300);
    // 过门 40 分钟：不用等，60 − 40 = 20 → 20 × 6
    const slow = jumpTimers([5, 5], 1, [40]);
    expect(slow[0]!.wait).toBe(0);
    expect(slow[1]!.fatigue).toBe(120);
  });
});
