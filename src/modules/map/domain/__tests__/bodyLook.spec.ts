import { describe, expect, it } from 'vitest';
import { shapeOf } from '../bodyShapes';
import { Surface, surfaceOf, type SurfaceKey } from '../bodySurface';
import { length, type Vec3 } from '../orbit';
import { rasterSphere } from '../sphereRaster';
import { STAR_TYPES, starColor } from '../stars';

const made = (key: SurfaceKey, seed: number, width = 32) => {
  const surface = new Surface(key, seed, width);
  surface.work();
  return surface;
};

describe('天体花纹', () => {
  it('按类型选花纹，不认识的行星按贫瘠画', () => {
    expect(surfaceOf({ kind: 'planet', typeID: 13 })).toBe('gas');
    expect(surfaceOf({ kind: 'planet', typeID: 30889 })).toBe('shattered');
    expect(surfaceOf({ kind: 'planet', typeID: 1 })).toBe('barren');
    expect(surfaceOf({ kind: 'moon', typeID: 14 })).toBe('moon');
    expect(surfaceOf({ kind: 'gate', typeID: 16 })).toBeUndefined();
  });

  it('同一颗每次相同，换一颗就不同', () => {
    expect(made('temperate', 7).data).toEqual(made('temperate', 7).data);
    expect(made('temperate', 7).data).not.toEqual(made('temperate', 8).data);
  });

  it('分几次算和一次算完结果一样', () => {
    const slow = new Surface('moon', 3, 32);
    let times = 0;
    while (!slow.ready) {
      slow.work(() => true);
      times++;
    }
    expect(times).toBe(16);
    expect(slow.data).toEqual(made('moon', 3).data);
  });
});

describe('贴到球上', () => {
  const draw = (key: SurfaceKey, light?: Vec3, air?: Vec3) => {
    const out = new Uint8ClampedArray(40 * 40 * 4);
    rasterSphere(out, made(key, 5), {
      width: 40,
      height: 40,
      x: 20,
      y: 20,
      radius: 16,
      right: [1, 0, 0],
      up: [0, 1, 0],
      toward: [0, 0, 1],
      light,
      air,
    });
    const at = (x: number, y: number) => [...out.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4)];
    return { at, sum: (x: number, y: number) => at(x, y)[0]! + at(x, y)[1]! + at(x, y)[2]! };
  };

  it('朝着恒星的一侧亮，球外透明', () => {
    const { at, sum } = draw('barren', [1, 0, 0]);
    expect(sum(32, 20)).toBeGreaterThan(sum(8, 20) * 4);
    expect(at(1, 1)[3]).toBe(0);
    expect(at(20, 20)[3]).toBe(255);
  });

  it('大气只在朝着恒星的一侧', () => {
    const { at } = draw('gas', [1, 0, 0], [100, 150, 255]);
    expect(at(36, 20)[3]).toBeGreaterThan(0);
    expect(at(3, 20)[3]).toBe(0);
  });
});

it('简化外形都在自身半径之内，朝向是单位长度', () => {
  for (const kind of ['station', 'gate'] as const) {
    for (const race of [0, 1, 2, 4, 8, 16, 135]) {
      const { faces } = shapeOf(kind, race);
      expect(faces.length).toBeGreaterThan(10);
      for (const { points, normal } of faces) {
        expect(length(normal)).toBeCloseTo(1);
        for (const point of points) expect(length(point)).toBeLessThan(1.1);
      }
    }
  }
});

it('恒星按类型取颜色，不认识的类型按温度', () => {
  const all = Object.values(STAR_TYPES).flat();
  expect(all).toHaveLength(38);
  expect(new Set(all).size).toBe(38);
  // 粉色恒星的温度和黄色的差不多，只看温度会认错
  expect(starColor(3797, 5700)).not.toBe(starColor(6, 5700));
  expect(starColor(-1, 12000)).toBe(starColor(9));
});
