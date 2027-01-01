import { Euler, Quaternion, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { turnOf } from '@/shared/orbit/turn';
import { facingOf } from '../facing';

const JITA = 60003760;
const ahead = (turn: readonly [number, number, number, number]) =>
  new Vector3(0, 0, 1).applyQuaternion(new Quaternion(...turn));

it('先滚转，再俯仰，最后偏航', () => {
  const [yaw, pitch, roll] = [207.5, 9.7, 11].map((v) => (v * Math.PI) / 180);
  const wanted = new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'));
  turnOf(207.5, 9.7, 11).forEach((v, i) => expect(v).toBeCloseTo(wanted.toArray()[i]!, 9));
});

it('Jita 4-4 的正面朝着 206.8 度，不是默认的朝向', () => {
  const { x, y, z } = ahead(facingOf(JITA)!);
  expect(x).toBeCloseTo(Math.sin((206.803 * Math.PI) / 180), 4);
  expect(y).toBeCloseTo(0, 9);
  expect(z).toBeCloseTo(Math.cos((206.803 * Math.PI) / 180), 4);
});

it('正偏航把正面从 +Z 转向 +X，正俯仰让正面往下', () => {
  expect(ahead(turnOf(90, 0, 0)).x).toBeCloseTo(1, 9);
  expect(ahead(turnOf(0, 90, 0)).y).toBeCloseTo(-1, 9);
});

it('没有单独写的不转', () => expect(facingOf(1)).toBeUndefined());
