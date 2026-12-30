import { expect, it } from 'vitest';
import { fromAbove, northUp } from '../compass';

it('转回北朝上：高低和远近不变', () => {
  const [x, y, z] = northUp([3, 5, -4]);
  expect([x, y, z]).toEqual([0, 5, 5]);
});

it('转到正上方：远近不变，北边仍然朝上；已经在正上方时不动', () => {
  const above = fromAbove([3, 0, -4]);
  expect(Math.hypot(...above)).toBeCloseTo(5);
  expect(above[1]).toBeCloseTo(5, 4);
  expect(above[2]).toBeGreaterThan(0);
  fromAbove(above).forEach((value, i) => expect(value).toBeCloseTo(above[i]!, 9));
});
