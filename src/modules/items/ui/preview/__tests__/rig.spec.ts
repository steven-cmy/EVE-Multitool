import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { rigOf } from '../../../../../../scripts/model-preview/rig.mjs';
import { Rig } from '../rig';

/** 曲线直接写成“时间 → 值”的函数 */
type Curve = { degree: number; at: (time: number) => number[] };
const curves = {
  decode: (curve: object) => curve,
  sample: (_out: number[], curve: object, time: number) => (curve as Curve).at(time),
};
const fixed = (...value: number[]): Curve => ({ degree: 0, at: () => value });
const clip = (name: string, duration: number, tracks: Record<string, (t: number) => number>) => ({
  name,
  duration,
  trackGroups: [
    {
      transformTracks: Object.entries(tracks).map(([bone, x]) => ({
        name: bone,
        position: { degree: 1, at: (time: number) => [x(time), 0, 0] },
        orientation: fixed(0, 0, 0, 1),
      })),
    },
  ],
});
const file = {
  models: [
    {
      skeleton: {
        bones: [
          { name: 'Root', parentIndex: -1 },
          { name: 'Wing', parentIndex: 0, position: [10, 0, 0] },
          { name: 'Rotor', parentIndex: 1 },
        ],
      },
    },
  ],
  meshes: [{ boneBindings: [{ name: 'Root' }, { name: 'Rotor' }, { name: 'Wing' }] }],
  animations: [
    clip('NormalLoop', 1, { Wing: () => 10, Rotor: () => 0 }),
    clip('Normal2Warp', 2, { Wing: (t) => 10 + t * 5, Rotor: () => 0 }),
    clip('WarpLoop', 1, { Wing: () => 20, Rotor: () => 0 }),
    clip('Warp2Normal', 4, { Wing: (t) => 20 - t * 2.5, Rotor: () => 0 }),
    clip('SniperModeLoop', 6, { Wing: () => 30, Rotor: () => 0 }),
    clip('Layer1Loop', 2, { Wing: () => 0, Rotor: (t) => t }),
  ],
};
const make = () => {
  const { info, data } = rigOf(file, curves)!;
  return new Rig(info, data);
};
/** 骨骼编号按模型的绑定顺序：1 是转子，2 是机翼 */
const moved = (rig: Rig, bone: number) => new Vector3().applyMatrix4(rig.matrix(bone)).x;

describe('骨骼动画的数据', () => {
  it('不动的只存一格，叠加的一层只留会动的骨骼', () => {
    const { info } = rigOf(file, curves)!;
    expect(info.bindings).toEqual([0, 2, 1]);
    expect(info.clips.normal!.tracks.map((track) => track.frames)).toEqual([1, 1]);
    expect(info.clips.toWarp!.tracks.map((track) => track.frames)).toEqual([41, 1]);
    expect(info.clips.layer!.tracks.map((track) => track.bone)).toEqual([2]);
  });

  it('没有动画的模型不给', () => {
    expect(rigOf({ ...file, animations: [] }, curves)).toBeUndefined();
  });
});

describe('进出跃迁', () => {
  it('展开放完一遍停在跃迁中，收回后回到平时', () => {
    const rig = make();
    rig.update(100);
    expect(moved(rig, 2)).toBeCloseTo(0);
    rig.warp(true, 100);
    rig.update(100);
    expect(rig.update(101)).toBe(true);
    expect(rig.stage).toBe('toWarp');
    expect(moved(rig, 2)).toBeCloseTo(5);
    expect(rig.update(102.1)).toBe(false);
    expect(rig.stage).toBe('warp');
    expect(moved(rig, 2)).toBeCloseTo(10);
    rig.warp(false, 103);
    rig.update(103);
    rig.update(105);
    expect(rig.stage).toBe('toNormal');
    expect(moved(rig, 2)).toBeCloseTo(5);
    rig.update(107.1);
    expect(rig.stage).toBe('normal');
    expect(moved(rig, 2)).toBeCloseTo(0);
  });

  it('中途改主意，等展开放完再收回', () => {
    const rig = make();
    rig.warp(true, 0);
    rig.update(0);
    rig.warp(false, 1);
    rig.update(1);
    expect(rig.stage).toBe('toWarp');
    rig.update(2.1);
    expect(rig.stage).toBe('toNormal');
  });

  it('进入跃迁的程度跟着展开和收回走', () => {
    const rig = make();
    rig.update(0);
    expect(rig.warped(0)).toBe(0);
    rig.warp(true, 0);
    rig.update(0);
    rig.update(1);
    expect(rig.warped(1)).toBeCloseTo(0.5);
    rig.update(2.1);
    expect(rig.warped(2.1)).toBe(1);
    rig.warp(false, 3);
    rig.update(3);
    rig.update(4);
    expect(rig.warped(4)).toBeCloseTo(0.75);
  });

  it('不播过程时直接换过去', () => {
    const rig = make();
    rig.warp(true, 0, true);
    rig.update(0);
    expect(rig.stage).toBe('warp');
    expect(moved(rig, 2)).toBeCloseTo(10);
  });

  it('转子一直转，并且跟着机翼走', () => {
    const rig = make();
    rig.warp(true, 0, true);
    rig.update(1);
    expect(rig.spins).toBe(true);
    expect(moved(rig, 1)).toBeCloseTo(11);
  });

  it('换涂装后接着放', () => {
    const rig = make();
    rig.warp(true, 0);
    rig.update(0);
    const next = make();
    next.restore(rig.pose);
    next.update(1);
    expect(next.stage).toBe('toWarp');
    expect(moved(next, 2)).toBeCloseTo(5);
  });
});

describe('战术驱逐舰的模式', () => {
  it('换掉平时的姿势，跃迁中不受影响', () => {
    const rig = make();
    rig.stance = 'sniper';
    rig.update(0);
    expect(moved(rig, 2)).toBeCloseTo(20);
    rig.warp(true, 0, true);
    rig.update(0.5);
    expect(moved(rig, 2)).toBeCloseTo(10);
  });

  it('没有这种姿势、没选模式时照平时的', () => {
    const rig = make();
    rig.stance = 'speed';
    rig.update(0);
    expect(moved(rig, 2)).toBeCloseTo(0);
  });

  it('没有挂在骨骼上的特效不跟着动', () => {
    const rig = make();
    rig.stance = 'sniper';
    rig.update(0);
    expect(new Vector3().applyMatrix4(rig.matrix(undefined)).x).toBe(0);
  });
});
