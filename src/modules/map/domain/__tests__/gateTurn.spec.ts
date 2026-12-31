import { Matrix4, Quaternion, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { farPoint, gateTurn } from '../gateLines';
import type { Vec3 } from '@/shared/orbit/camera';

const system = (position: Vec3, flat: [number, number]) =>
  ({ position, flat }) as unknown as MapSystem;
const here = system([0, 0, 0], [0, 0]);
const gate: Vec3 = [3e11, -2e10, 5e11];

const axes = (far: Vec3, from = gate) => {
  const turn = new Matrix4().makeRotationFromQuaternion(new Quaternion(...gateTurn(from, far)));
  const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
  turn.extractBasis(x, y, z);
  return { x, y, z };
};

it.each([
  [
    [5, 1, 2],
    [4, -3],
  ],
  [
    [-5, 3, 2],
    [-4, 3],
  ],
  [
    [1, -8, -9],
    [0.1, 9],
  ],
  [
    [-0.2, 0, -9],
    [-6, -1],
  ],
] as [Vec3, [number, number]][])('正前方对着目的地 %j，不歪', (position, flat) => {
  for (const mode of ['2d', '3d'] as const) {
    const far = farPoint(gate, here, system(position, flat), mode)!;
    const { x, y, z } = axes(far);
    const way = new Vector3(...far).sub(new Vector3(...gate)).normalize();
    expect(z.distanceTo(way)).toBeLessThan(1e-9);
    expect(Math.abs(x.y)).toBeLessThan(1e-9);
    expect(y.y).toBeGreaterThanOrEqual(0);
    expect(x.clone().cross(y).distanceTo(z)).toBeLessThan(1e-9);
  }
});

it('正对着上面、下面，或两点重合时也是数字', () => {
  for (const [far, up] of [
    [[0, 9, 0], 1],
    [[0, -9, 0], -1],
  ] as [Vec3, number][]) {
    expect(axes(far, [0, 0, 0]).z.y).toBeCloseTo(up);
  }
  expect(gateTurn(gate, gate).every(Number.isFinite)).toBe(true);
});
