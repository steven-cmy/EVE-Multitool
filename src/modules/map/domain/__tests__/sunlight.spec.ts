import { expect, it } from 'vitest';
import { covered, sunShare } from '../sunlight';

const STAR = 1e8;
const at = [1e11, 0, 0] as const;
const ball = (x: number, y: number, radius: number) => ({ position: [x, y, 0] as const, radius });

it('没有挡的是 1，正后方是 0，影子边上在中间', () => {
  expect(sunShare(at, STAR, [])).toBe(1);
  // 看过去恒星的半径约 0.001，挡的一方约 0.01
  expect(sunShare(at, STAR, [ball(9.9e10, 0, 1e7)])).toBe(0);
  const edge = sunShare(at, STAR, [ball(9.9e10, 1e7, 1e7)]);
  expect(edge).toBeGreaterThan(0.3);
  expect(edge).toBeLessThan(0.7);
  expect(sunShare(at, STAR, [ball(9.9e10, 2e7, 1e7)])).toBe(1);
});

it('在恒星背面、离恒星更远、把自己包在里面的都不挡', () => {
  expect(sunShare(at, STAR, [ball(-9e10, 0, 1e7)])).toBe(1);
  expect(sunShare(at, STAR, [ball(1.1e11, 0, 1e7)])).toBe(1);
  expect(sunShare(at, STAR, [ball(1e11 - 5e6, 0, 1e7)])).toBe(1);
});

it('看上去比恒星小的，正中也只挡掉面积比', () => {
  const small = sunShare(at, STAR, [ball(9.9e10, 0, 5e5)]);
  expect(small).toBeCloseTo(0.75, 2);
  expect(covered(2, 1, 0)).toBe(0.25);
});

it('没有恒星、缺半径时当没挡', () => {
  expect(sunShare(at, undefined, [ball(9.9e10, 0, 1e7)])).toBe(1);
  expect(sunShare([0, 0, 0], STAR, [ball(9.9e10, 0, 1e7)])).toBe(1);
});

it('Jita：60003760 露在外面，60000364 在卫星的影子里', () => {
  const moons = [
    { position: [-646272090714, -112897356904, -1120268566990] as const, radius: 2450000 },
    { position: [-107073753739, -18704728186, 436342969469] as const, radius: 820000 },
  ];
  const star = 513100000;
  expect(sunShare([-107303362560, -18744975360, 436489052160], star, moons)).toBe(1);
  expect(sunShare([-646276177920, -112899563520, -1120272752640], star, moons)).toBe(0);
});
