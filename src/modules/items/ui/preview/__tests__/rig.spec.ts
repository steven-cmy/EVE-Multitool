import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { rigOf, startOf, TURRET_CLIPS } from '../../../../../../scripts/model-preview/rig.mjs';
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
    expect(info.clips['normal>warp']!.tracks.map((track) => track.frames)).toEqual([41, 1]);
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

/** 只有一根骨骼的模型，每段动画是它的 x 从多少到多少 */
const single = (clips: Record<string, [number, number]>, names?: Record<string, string[]>) => {
  const { info, data } = rigOf(
    {
      models: [{ skeleton: { bones: [{ name: 'Door', parentIndex: -1 }] } }],
      meshes: [{ boneBindings: [{ name: 'Door' }] }],
      animations: Object.entries(clips).map(([name, [from, to]]) =>
        clip(name, 2, { Door: (t) => from + ((to - from) * t) / 2 }),
      ),
    },
    curves,
    names,
  )!;
  return { info, rig: new Rig({ ...info, start: startOf(info) }, data) };
};
const x = (rig: Rig) => moved(rig, 0);

describe('换姿势', () => {
  it('放一遍过渡再停在新的姿势，能换回来', () => {
    const { rig } = single({
      NormalLoop: [0, 0],
      SiegeLoop: [10, 10],
      StartSiege: [0, 10],
      EndSiege: [10, 0],
    });
    expect(rig.poses).toEqual(['normal', 'siege']);
    rig.update(0);
    rig.take('siege', 0);
    rig.update(0);
    expect(rig.update(1)).toBe(true);
    expect(x(rig)).toBeCloseTo(5);
    expect(rig.update(2.1)).toBe(false);
    expect(x(rig)).toBeCloseTo(10);
    rig.take('normal', 3);
    rig.update(3);
    rig.update(4);
    expect(x(rig)).toBeCloseTo(5);
  });

  it('缺停下来的那一段时，停在过渡的那一头', () => {
    const { rig } = single({ StartSiege: [0, 10], EndSiege: [10, 0] });
    expect(rig.poses).toEqual(['normal', 'siege']);
    rig.take('siege', 0, true);
    rig.update(0);
    expect(x(rig)).toBeCloseTo(10);
  });

  it('会战中直接跃迁，用它自己的那段过渡', () => {
    const { rig } = single({
      NormalLoop: [0, 0],
      SiegeLoop: [10, 10],
      Siege2Warp: [10, 20],
      Normal2Warp: [0, 20],
      Warp: [20, 20],
      Warp2Normal: [20, 0],
    });
    rig.take('siege', 0, true);
    rig.warp(true, 0);
    rig.update(0);
    rig.update(1);
    expect(rig.stage).toBe('toWarp');
    expect(x(rig)).toBeCloseTo(15);
    expect(rig.warped(1)).toBeCloseTo(0.5);
  });

  it('没有过渡的，从现在的样子慢慢移过去', () => {
    const { rig } = single({ NormalLoop: [0, 0], AttackLoop: [10, 10] });
    rig.update(0);
    rig.take('attack', 1);
    rig.update(1);
    expect(x(rig)).toBeCloseTo(0);
    rig.update(1.2);
    expect(x(rig)).toBeCloseTo(5);
    rig.update(2);
    expect(x(rig)).toBeCloseTo(10);
  });

  it('减少动态效果时直接换', () => {
    const { rig } = single({ NormalLoop: [0, 0], AttackLoop: [10, 10] });
    rig.update(0);
    rig.take('attack', 0, true);
    rig.update(0);
    expect(x(rig)).toBeCloseTo(10);
  });
});

describe('战术驱逐舰的模式', () => {
  const make = () =>
    single({
      NormalLoop: [0, 0],
      DefensiveModeLoop: [10, 10],
      SpeedModeLoop: [20, 20],
      SniperModeLoop: [30, 30],
      Speed2Sniper: [20, 30],
    }).rig;

  it('平时是推进模式，菜单里只有三种模式', () => {
    const rig = make();
    rig.update(0);
    expect(x(rig)).toBeCloseTo(20);
    expect(rig.poses).toEqual(['defense', 'speed', 'sniper']);
  });

  it('切换时放过渡', () => {
    const rig = make();
    rig.update(0);
    rig.take('sniper', 0);
    rig.update(0);
    rig.update(1);
    expect(x(rig)).toBeCloseTo(25);
  });

  it('没有这种姿势时不变', () => {
    const rig = make();
    rig.take('siege', 0, true);
    rig.update(0);
    expect(rig.chosen).toBe('speed');
    expect(x(rig)).toBeCloseTo(20);
  });
});

describe('机库门', () => {
  it('打开和关上各放一遍，跃迁时关着', () => {
    const { rig } = single({
      Doors_Closed: [0, 0],
      Doors_Closed2Open: [0, 10],
      Doors_open: [10, 10],
      Doors_open2Closed: [10, 0],
      Normal2Warp: [0, 0],
      WarpLoop: [0, 0],
      Warp2Normal: [0, 0],
    });
    expect(rig.hasDoors).toBe(true);
    rig.open(true, 0);
    rig.update(0);
    rig.update(1);
    expect(x(rig)).toBeCloseTo(5);
    rig.update(2.1);
    expect(x(rig)).toBeCloseTo(10);
    rig.warp(true, 3);
    rig.update(3);
    rig.update(4);
    expect(x(rig)).toBeCloseTo(5);
    rig.update(5.1);
    expect(x(rig)).toBeCloseTo(0);
  });
});

describe('炮台', () => {
  const make = () =>
    single(
      {
        Active: [10, 10],
        Inactive: [0, 0],
        Deploy: [0, 10],
        Pack: [10, 0],
        Fire: [10, 12],
        Fire01: [10, 14],
        Reload: [10, 20],
      },
      TURRET_CLIPS,
    ).rig;

  it('平时是展开的，可以收起', () => {
    const rig = make();
    expect(rig.poses).toEqual(['packed', 'normal', 'fire']);
    rig.update(0);
    expect(x(rig)).toBeCloseTo(10);
    rig.take('packed', 0);
    rig.update(0);
    rig.update(1);
    expect(x(rig)).toBeCloseTo(5);
  });

  it('开火的几段轮着放，中间停一下', () => {
    const rig = make();
    rig.take('fire', 0, true);
    rig.update(1);
    expect(x(rig)).toBeCloseTo(11);
    rig.update(3);
    expect(x(rig)).toBeCloseTo(10);
    rig.update(4.5);
    expect(x(rig)).toBeCloseTo(12);
  });

  it('装填一次后回到原来的样子；收起来的先展开', () => {
    const rig = make();
    rig.update(0);
    rig.take('packed', 0, true);
    rig.reload();
    expect(rig.chosen).toBe('normal');
    rig.update(0);
    rig.update(2);
    rig.update(3);
    expect(x(rig)).toBeCloseTo(15);
    // 装填的最后一格和平时接不上，慢慢移回去
    rig.update(4.1);
    rig.update(5);
    expect(x(rig)).toBeCloseTo(10);
    expect(rig.update(10)).toBe(false);
  });
});

it('没有挂在骨骼上的特效不跟着动', () => {
  const rig = make();
  rig.take('sniper', 0, true);
  rig.update(0);
  expect(new Vector3().applyMatrix4(rig.matrix(undefined)).x).toBe(0);
});

it('模型不是按骨骼的静止姿势做的，用它自己记的基准；骨骼可以缩放', () => {
  const { info, data } = rigOf(
    {
      models: [
        {
          skeleton: {
            bones: [
              {
                name: 'Arm',
                parentIndex: -1,
                inverse: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -4, 0, 0, 1],
              },
            ],
          },
        },
      ],
      meshes: [{ boneBindings: [{ name: 'Arm' }] }],
      animations: [
        {
          name: 'NormalLoop',
          duration: 1,
          trackGroups: [
            {
              transformTracks: [
                {
                  name: 'Arm',
                  position: fixed(10, 0, 0),
                  orientation: fixed(0, 0, 0, 1),
                  scaleShear: fixed(2, 0, 0, 0, 1, 0, 0, 0, 1),
                },
              ],
            },
          ],
        },
      ],
    },
    curves,
  )!;
  const rig = new Rig(info, data);
  rig.update(0);
  // 基准在 4，离它 1 的点放大一倍后在 12
  expect(new Vector3(5, 0, 0).applyMatrix4(rig.matrix(0)).x).toBeCloseTo(12);
});
