import { expect, it } from 'vitest';
import { maxGlows, pointAt, pulseCount, pulseGlows, routePath, segmentAt } from '../routePulse';

const path = routePath([
  [0, 0, 0],
  [3, 4, 0],
  [3, 4, 10],
]);

it('按走过的长度取位置', () => {
  expect(path.total).toBe(15);
  expect([0, 4.9, 5, 99].map((at) => segmentAt(path, at))).toEqual([0, 0, 1, 1]);
  expect(pointAt(path, 0)).toEqual([0, 0, 0]);
  expect(pointAt(path, 5)).toEqual([3, 4, 0]);
  expect(pointAt(path, 10)).toEqual([3, 4, 5]);
  expect(pointAt(path, 99)).toEqual([3, 4, 10]);
});
it('亮光只在线上，头最亮，经过拐点时断开；长路线有多段', () => {
  expect(pulseGlows(path, 0)).toEqual([]);
  for (let seconds = 0; seconds < 3; seconds += 0.05) {
    const glows = pulseGlows(path, seconds);
    expect(glows.length).toBeLessThanOrEqual(maxGlows(2));
    for (const { segment, from, to, fromLight, toLight } of glows) {
      expect(from).toBeGreaterThanOrEqual(path.lengths[segment]!);
      expect(to).toBeLessThanOrEqual(path.lengths[segment + 1]!);
      expect(toLight).toBeGreaterThan(fromLight);
    }
    expect(glows[glows.length - 1]?.toLight ?? 1).toBeCloseTo(1);
  }
  expect(pulseCount(40)).toBe(4);
});
