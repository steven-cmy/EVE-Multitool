import { expect, it } from 'vitest';
import { pointAt, pulseCount, pulseDots, routePath, segmentAt, TAIL } from '../routePulse';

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
it('光点一直在路线上，头最亮；刚出发时尾巴不亮；长路线有多个', () => {
  const dots = pulseDots(path, 0);
  expect(dots).toHaveLength(TAIL * pulseCount(2));
  expect(dots[0]).toEqual({ distance: 0, light: 1 });
  expect(dots.slice(1).every((dot) => dot.light === 0)).toBe(true);
  for (const { distance } of pulseDots(path, 7.3)) {
    expect(distance).toBeGreaterThanOrEqual(0);
    expect(distance).toBeLessThanOrEqual(path.total);
  }
  expect(pulseCount(40)).toBe(4);
});
