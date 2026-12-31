// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  compose,
  effectPlaces,
  evaluate,
  introOf,
  multiply,
  sampleCurve,
} from '../../scripts/model-preview/effects.mjs';
import { effectStates, liveOf } from './liveStates';

const key = (time: number, value: number, interpolation = 1) => ({ time, value, interpolation });

describe('特效的曲线和算式', () => {
  it('线性插值，两端停住，循环的绕回来', () => {
    const curve = { keys: [key(0, 0), key(2, 10)] };
    expect(sampleCurve(curve, 1)).toBe(5);
    expect(sampleCurve(curve, 5)).toBe(10);
    expect(sampleCurve({ ...curve, extrapolationAfter: 1 }, 5)).toBe(5);
    expect(sampleCurve({ keys: [] }, 1)).toBe(0);
  });

  it('算式只认数字、变量和几个函数，别的当 0', () => {
    expect(evaluate('1 + 2 * (a - 1)', { a: 3 })).toBe(5);
    expect(evaluate('max(0, -a) + min(a, 2)', { a: 3 })).toBe(2);
    expect(evaluate('speed() / 2', { speed: () => 1 })).toBe(0.5);
    expect(evaluate('1 / 0', {})).toBe(0);
    expect(evaluate('a; b', { a: 1 })).toBe(0);
  });

  it('先缩放，再旋转，再平移', () => {
    const turn = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
    const matrix = multiply(compose([1, 0, 0], undefined, [2, 2, 2]), compose([0, 5, 0], turn));
    expect(matrix.slice(12, 15).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0, 5, -1]);
  });
});

describe('特效的灯', () => {
  const light = {
    _type: 'Tr2PointLight',
    position: [0, 0, 1],
    color: [1, 0.5, 0, 1],
    brightness: 2,
    radius: 10,
  };
  const tree = (extra = {}) => ({
    _type: 'EveChildContainer',
    translation: [0, 3, 0],
    lights: [light],
    ...extra,
  });
  // 根节点自己的位置不算，所以外面套一层
  const lights = (source: object) =>
    effectStates([{ tree: { objects: [source] } }], {}, { colorSet: {} }, new Set(['primary']))
      .still.lights;

  it('位置随容器走，亮度乘进颜色', () => {
    expect(lights(tree())).toMatchObject([{ position: [0, 3, 1], color: [2, 1, 0], radius: 10 }]);
  });

  it('隐藏的容器不画', () => {
    expect(lights(tree({ display: false }))).toEqual([]);
  });

  it('跟着骨骼动的写明骨骼和容器自己的变换', () => {
    const transformModifiers = [{ _type: 'EveChildModifierAttachToBone', boneIndex: 4 }];
    const attached = tree({ transformModifiers });
    expect(lights(attached)).toMatchObject([{ bone: 4, position: [0, 3, 1] }]);
    expect(lights(attached)[0]!.around!.slice(12, 15)).toEqual([0, 3, 0]);
    const plain = tree({ translation: [0, 0, 0], transformModifiers });
    expect(lights(plain)[0]).not.toHaveProperty('around');
  });

  it('跃迁的三段按船体动画的时间取，平时藏着的到时候才显示', () => {
    const hidden = {
      _type: 'EveChildContainer',
      _id: 1,
      display: false,
      lights: [light],
      curveSets: [
        {
          _type: 'TriCurveSet',
          name: 'ShipStandard',
          ranges: [
            { name: 'NormalLoop', startTime: 0, endTime: 1 },
            { name: 'Normal2Warp', startTime: 1, endTime: 3 },
            { name: 'WarpLoop', startTime: 3, endTime: 4 },
            { name: 'Warp2Normal', startTime: 4, endTime: 6 },
          ],
          curves: [
            { _type: 'Tr2CurveScalar', _id: 2, keys: [key(0, 0), key(1, 0), key(2, 1), key(5, 0)] },
          ],
          bindings: [
            {
              sourceObject: { _ref: 2 },
              destinationObject: { _ref: 1 },
              destinationAttribute: 'display',
            },
          ],
        },
      ],
    };
    const live = liveOf([{ tree: hidden }]);
    const lit = () => live.read().lights[0]!.shown !== false;
    const walk = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 10); i++) live.step(0.1);
    };
    live.step(0);
    expect(lit()).toBe(false);
    live.stage('Normal2Warp');
    walk(1.9);
    expect(lit()).toBe(true);
    live.stage('WarpLoop');
    walk(3);
    expect(lit()).toBe(true);
    live.stage('Warp2Normal');
    walk(2.1);
    expect(lit()).toBe(false);
  });

  it('停靠时亮停靠灯：起始状态过几秒转到停下来的那个，中途改过的显示开关一直有效', () => {
    const go = (name: string, condition: string) => ({ name, condition });
    const source = {
      _type: 'EveChildContainer',
      objects: [{ _type: 'EveChildContainer', name: 'Docked', display: false, lights: [light] }],
      controllers: [
        {
          _type: 'Tr2Controller',
          stateMachines: [
            {
              states: [
                { name: 'Normal', transitions: [go('Docking', 'isDocked')] },
                {
                  name: 'Docking',
                  actions: [
                    {
                      _type: 'Tr2ActionSetValue',
                      path: 'Owner.objects["Docked"]',
                      attribute: 'display',
                      value: '1',
                    },
                  ],
                  transitions: [go('Resting', 'StateTime() > 3')],
                },
                { name: 'Resting' },
              ],
            },
          ],
        },
      ],
    };
    const states = effectStates([{ tree: source }], {}, { colorSet: {} }, new Set(['primary']));
    expect(states.docked.lights).toHaveLength(1);
    expect(states.still.lights).toEqual([]);
  });

  it('只取看得见的那几组特效，路径换成客户端里的扩展名；同一个文件可以摆几份', () => {
    const hull = {
      sof6: true,
      childSets: [
        {
          items: [{ redFilePath: 'res:/a.red' }, { redFilePath: 'res:/a.red', scaling: [2, 2, 2] }],
        },
        { visibilityGroup: 'police', items: [{ redFilePath: 'res:/b.red' }] },
      ],
      children: [{ redFilePath: 'res:/old.red' }],
    };
    expect(effectPlaces(hull, {}, new Set(['primary']))).toEqual([
      { path: 'res:/a.black' },
      { path: 'res:/a.black', scaling: [2, 2, 2] },
    ]);
  });
});

describe('刚打开时的灯光', () => {
  const rig = {
    curveSets: [
      {
        curves: [
          { name: 'BrightnessForStatics', keys: [key(0, 0), key(1, 1)] },
          { name: 'ShipRotationCurve', yaw: { keys: [key(0, 0), key(2, 3)] } },
        ],
      },
    ],
  };

  it('从全黑亮到平时的亮度，最后停在平时的位置', () => {
    const intro = introOf(rig)!;
    expect(intro.light).toHaveLength(2 * intro.rate + 1);
    expect([intro.light[0], intro.light[intro.rate], intro.light[2 * intro.rate]]).toEqual([
      0, 1, 1,
    ]);
    expect([intro.turn[0], intro.turn[2 * intro.rate]]).toEqual([-3, 0]);
    expect(intro.last).toBe(3);
  });

  it('没有这组灯光时不播放', () => {
    expect(introOf({})).toBeUndefined();
  });
});

describe('重复的不重算，结果不变', () => {
  const key = (time: number, value: number) => ({ time, value, interpolation: 1 });
  const curve = (id: number, ...keys: object[]) => ({
    _type: 'Tr2CurveScalar',
    _id: id,
    keys,
    extrapolationAfter: 1,
  });
  const bind = (from: number, to: number, attribute: string, more = {}) => ({
    sourceObject: { _ref: from },
    destinationObject: { _ref: to },
    destinationAttribute: attribute,
    ...more,
  });
  const lamp = { _type: 'Tr2PointLight', _id: 1, color: [1, 1, 1, 1], brightness: 1, radius: 1 };
  const lightOf = (...curveSets: object[]) =>
    effectStates(
      [{ tree: { objects: [{ _type: 'EveChildContainer', lights: [lamp] }], curveSets } }],
      {},
      { colorSet: {} },
      new Set(['primary']),
    ).still.lights[0]!;

  it('后面的绑定改了前面那条的倍率，前面的跟着重算', () => {
    const light = lightOf({
      _type: 'TriCurveSet',
      curves: [curve(2, key(0, 1)), curve(3, key(0, 0.5))],
      bindings: [bind(2, 1, 'brightness', { _id: 4, scale: 1 }), bind(3, 4, 'scale')],
    });
    expect(light.color).toEqual([0.5, 0.5, 0.5]);
  });

  it('两组写同一处时，后面那组说了算，前面的在动也一样', () => {
    const moving = {
      _type: 'TriCurveSet',
      curves: [curve(2, key(0, 1), key(1, 3))],
      bindings: [bind(2, 1, 'brightness')],
    };
    const fixed = {
      _type: 'TriCurveSet',
      curves: [curve(3, key(0, 2))],
      bindings: [bind(3, 1, 'brightness')],
    };
    expect(lightOf(moving, fixed)).toMatchObject({ color: [2, 2, 2] });
    expect(lightOf(moving, fixed).loops).toBeUndefined();
    expect(lightOf(fixed, moving).loops?.color?.values.length).toBe(24);
  });

  it('父节点在动，没有改过的子节点也跟着走；不漏', () => {
    const tree = {
      objects: [
        {
          _type: 'EveChildContainer',
          _id: 5,
          translation: [0, 0, 0],
          objects: [{ _type: 'EveChildContainer', lights: [{ ...lamp, position: [0, 1, 0] }] }],
        },
      ],
      curveSets: [
        {
          _type: 'TriCurveSet',
          curves: [curve(2, key(0, 0), key(1, 24))],
          bindings: [bind(2, 5, 'translation.x')],
        },
      ],
    };
    const [light] = effectStates([{ tree }], {}, { colorSet: {} }, new Set(['primary'])).still
      .lights;
    // 停在走完一轮的地方
    expect(light!.position).toEqual([24, 1, 0]);
    expect(light!.loops!.position!.values.slice(1, 3)).toEqual([
      [1, 1, 0],
      [2, 1, 0],
    ]);
  });
});
