// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  compose,
  effectPaths,
  effectsOf,
  evaluate,
  introOf,
  multiply,
  sampleCurve,
} from '../../scripts/model-preview/effects.mjs';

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
  const lights = (source: object) =>
    effectsOf([source], {}, { colorSet: {} }, new Set(['primary'])).still.lights;

  it('位置随容器走，亮度乘进颜色', () => {
    expect(lights(tree())).toMatchObject([{ position: [0, 3, 1], color: [2, 1, 0], radius: 10 }]);
  });

  it('隐藏的容器不画', () => {
    expect(lights(tree({ display: false }))).toEqual([]);
  });

  it('只加载看得见的那几组特效，路径换成客户端里的扩展名', () => {
    const hull = {
      childSets: [
        { items: [{ redFilePath: 'res:/a.red' }, { redFilePath: 'res:/a.red' }] },
        { visibilityGroup: 'police', items: [{ redFilePath: 'res:/b.red' }] },
      ],
    };
    expect(effectPaths(hull, new Set(['primary']))).toEqual(['res:/a.black']);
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
  });

  it('没有这组灯光时不播放', () => {
    expect(introOf({})).toBeUndefined();
  });
});
