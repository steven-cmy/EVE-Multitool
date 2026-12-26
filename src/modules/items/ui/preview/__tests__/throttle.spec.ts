import { describe, expect, it } from 'vitest';
import { Throttle } from '../throttle';

const still = { speed: 0, idle: 0.3 };
const moving = { speed: 1, idle: 0.3 };
const run = (throttle: Throttle, from: number, to: number, goal: typeof still) => {
  const gains: number[] = [];
  for (let t = from; t <= to; t += 1 / 60) {
    throttle.update(t, goal);
    gains.push(throttle.gain);
  }
  return gains;
};

describe('火焰强度', () => {
  it('第一次直接到位', () => {
    const throttle = new Throttle();
    throttle.update(5, moving);
    expect(throttle.gain).toBeCloseTo(0.8);
  });

  it('起步时慢慢变强，稳定在八成', () => {
    const throttle = new Throttle();
    throttle.update(0, still);
    const gains = run(throttle, 0, 12, moving);
    expect(gains[0]).toBeCloseTo(0.3);
    expect(gains[60]).toBeGreaterThan(0.35);
    expect(gains[60]).toBeLessThan(0.75);
    expect(gains[gains.length - 1]).toBeCloseTo(0.8);
    expect(Math.max(...gains.slice(1).map((gain, i) => Math.abs(gain - gains[i]!)))).toBeLessThan(
      0.05,
    );
  });

  it('停靠时熄灭', () => {
    const throttle = new Throttle();
    throttle.update(0, moving);
    run(throttle, 0, 15, { speed: 0, idle: 0 });
    expect(throttle.update(20, { speed: 0, idle: 0 })).toBe(false);
    expect(throttle.gain).toBe(0);
    expect(throttle.speed).toBe(0);
  });

  it('不播过程时直接换过去', () => {
    const throttle = new Throttle();
    throttle.update(0, still);
    throttle.update(0, moving, true);
    expect(throttle.gain).toBeCloseTo(0.8);
  });
});
