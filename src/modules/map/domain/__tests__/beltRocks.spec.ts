import { expect, it } from 'vitest';
import { beltRocks } from '../beltRocks';

it('同一条小行星带每次摆法相同，石头都在半径之内', () => {
  const rocks = beltRocks(40009232);
  expect(beltRocks(40009232)).toEqual(rocks);
  expect(beltRocks(40009233)).not.toEqual(rocks);
  for (const { at, scale, rotation } of rocks) {
    expect(Math.hypot(...at!) + scale! / 2).toBeLessThan(1.2);
    expect(Math.hypot(...rotation!)).toBeCloseTo(1);
  }
});
