import { describe, expect, it } from 'vitest';
import { crawlSeconds, routeTime } from '../gateTime';
import { afterJump, hopFuel, skilledFuelPerLy } from '../jumpCost';

describe('跳跃燃料', () => {
  it('每跳向上取整；两个技能各减一成一级', () => {
    expect(hopFuel(2, 100)).toBe(200);
    expect(hopFuel(2.001, 100)).toBe(201);
    expect(skilledFuelPerLy(1000, 5)).toBe(500);
    expect(skilledFuelPerLy(1000, 5, 5)).toBe(250);
  });
});

describe('跳跃冷却和疲劳', () => {
  it('CCP 2014-10-30 公告里的例子', () => {
    // 第一跳 5 光年：冷却 6 分钟，疲劳 60 分钟
    expect(afterJump(0, 5)).toEqual({ cooldown: 6, fatigue: 60 });
    // 疲劳 54 分钟再跳 5 光年：冷却 max(5.4, 6)；疲劳 324，现在封顶 300
    expect(afterJump(54, 5)).toEqual({ cooldown: 6, fatigue: 300 });
    // 减免 90% 的船跳 10 光年只算 1 光年
    expect(afterJump(0, 10 * 0.1)).toEqual({ cooldown: 2, fatigue: 20 });
  });
  it('冷却按起跳前的疲劳算，封顶 30 分钟', () => {
    expect(afterJump(200, 1).cooldown).toBe(20);
    expect(afterJump(300, 40).cooldown).toBe(30);
  });
  it('等冷却时疲劳跟着消退，下一跳在剩下的疲劳上再乘', () => {
    const { hops } = routeTime([{ kind: 'jump', lightYears: [5, 5, 5] }], undefined).legs[0]!;
    expect(hops.map((row) => row.wait)).toEqual([0, 6, 6]);
    expect(hops[2]!.cooldown).toBeCloseTo(29.4);
    expect(hops[2]!.fatigue).toBe(300);
  });
  it('出发时已有的疲劳和冷却，和多等的时间', () => {
    const time = routeTime([{ kind: 'jump', lightYears: [5], holds: [40] }], undefined, {
      start: { fatigue: 65, cooldown: 5 },
    });
    expect(time.legs[0]!.hops[0]).toMatchObject({ wait: 45, hold: 40 });
    expect(time.wait).toBe(45 * 60);
    expect(time.fatigue).toBe(120);
  });
});

it('自动导航每道门多飞 7.5 公里，算上加速', () => {
  // 加速很快时就是 距离 ÷ 速度
  expect(crawlSeconds(0.001, 250)).toBeCloseTo(30, 1);
  const seconds = crawlSeconds(10, 100);
  const ramp = 10 / Math.log(4);
  expect(100 * (seconds - ramp * (1 - Math.exp(-seconds / ramp)))).toBeCloseTo(7500, 3);
});
