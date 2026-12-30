import { expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { farPoint } from '../gateLines';
import { toCamera, toScreen } from '../orbit';
import { FLAT_SCALE, nearestStar, placeSky, skyStars, type SkyView } from '../sky';

const view = { width: 800, height: 600 };
const system = (id: number, position: number[], flat?: number[]) =>
  ({ id, name: `S${id}`, position, flat, regionID: 1, security: 0.5 }) as unknown as MapSystem;
const here = system(1, [10, 2, -5], [3, 4]);
const there = system(2, [12, 1, 3], [4, 6]);
const stars = skyStars(
  [here, there, system(3, [10, 2, -20], [3, 3]), system(4, [0, 0, 0])],
  () => ({
    security: '0.5',
    color: '#ffffff',
    region: 'R',
  }),
);
const from = (more: Partial<SkyView> = {}): SkyView => ({
  at: stars[0]!.at,
  flat: stars[0]!.flat,
  yaw: 0.2,
  pitch: -0.1,
  away: 0.002,
  scale: FLAT_SCALE,
  mix: 0,
  ...more,
});

it('没有平面布局位置的（虫洞、深渊）不画', () => {
  expect(stars.map(({ id }) => id)).toEqual([1, 2, 3]);
});

it('3D 里在真实方向上，和通往它的连线对得上', () => {
  const places = placeSky(stars, view, from({ yaw: -0.1, pitch: 0.1 }));
  const camera = { target: [0, 0, 0], yaw: -0.1, pitch: 0.1, distance: 1e13 } as const;
  const line = toScreen(toCamera(camera)(farPoint([0, 0, 0], here, there, '3d')!), view);
  expect(places[3]).toBeCloseTo(line[0], 0);
  expect(places[4]).toBeCloseTo(line[1], 0);
  expect(places[5]).toBeGreaterThan(0);
  // 在背后的不画
  expect(places[8]).toBe(0);
});

it('2D 里按平面布局摆，从现在的星系往外', () => {
  const places = placeSky(stars, view, from({ yaw: 0, pitch: Math.PI / 2, mix: 1 }));
  expect([places[0], places[1]]).toEqual([400, 300]);
  expect(places[3]).toBeCloseTo(400 + FLAT_SCALE);
  expect(places[4]).toBeCloseTo(300 - 2 * FLAT_SCALE);
});

it('换 2D、3D 时每颗都连续地移过去，没有一步跳很远', () => {
  let before = placeSky(stars, view, from()).slice();
  for (let i = 1; i <= 50; i++) {
    const places = placeSky(stars, view, from({ mix: i / 50 })).slice();
    const step = Math.max(...[3, 4, 6, 7].map((k) => Math.abs(places[k]! - before[k]!)));
    expect(step).toBeLessThan(i === 1 ? Infinity : 40);
    before = places;
  }
});

it('取最近的一颗，太远和看不见的不算', () => {
  const places = new Float32Array([10, 10, 1, 14, 10, 1, 12.5, 10, 0]);
  expect(nearestStar(places, 13, 10, 7)).toBe(1);
  expect(nearestStar(places, 30, 10, 7)).toBe(-1);
});
