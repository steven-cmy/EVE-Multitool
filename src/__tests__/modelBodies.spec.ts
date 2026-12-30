import { describe, expect, it } from 'vitest';
import { bodyFile, isSkyBound, layersOf } from '../../scripts/model-preview/bodies.mjs';
import { flareFile, flareOf } from '../../scripts/model-preview/flares.mjs';
import { parseDds } from '@/modules/items/ui/preview/dds';
import { Color, Vector3 } from 'three';
import {
  curveAt,
  curveInputs,
  flareSize,
  visibleShare,
} from '@/modules/items/ui/preview/body/flare';
import { beforeToneMapping, toneOf } from '@/modules/items/ui/preview/body/tones';
import { levelsOf, rampGain } from '@/modules/items/ui/preview/body/shading';

const mesh = (list: string, shader: string, extra = {}) => ({
  geometryResPath: 'res:/A/Ball.gr2',
  [list]: [
    {
      index: 2,
      effect: {
        effectFilePath: `res:/x/${shader}.fx`,
        parameters: [{ name: 'Speed', value: 3 }],
        resources: [{ name: 'Map', resourcePath: 'res:/A/Map.dds' }],
      },
      ...extra,
    },
  ],
});

describe('天体的配方', () => {
  it('把树摊平：着色器、参数、贴图和叠起来的位置', () => {
    const layers = layersOf({
      effectChildren: [
        {
          name: 'Inner',
          translation: [1, 0, 0],
          mesh: mesh('additiveAreas', 'SunCorona'),
          objects: [{ translation: [0, 2, 0], mesh: mesh('opaqueAreas', 'SunSurface') }],
        },
      ],
    });
    expect(layers).toHaveLength(2);
    expect(layers[0]).toMatchObject({
      shader: 'suncorona',
      blend: 'add',
      geometry: 'res:/a/ball.gr2',
      area: 2,
      params: { Speed: [3] },
      maps: { Map: 'res:/a/map.dds' },
    });
    expect(layers[1]!.group).toBe('Inner');
    expect(layers[1]!.matrix.slice(12, 15)).toEqual([1, 2, 0]);
  });

  it('不收隐藏的、只给低画质的和翻面的', () => {
    const tree = {
      children: [
        { display: false, mesh: mesh('opaqueAreas', 'a') },
        { displayFilter: 0, mesh: mesh('opaqueAreas', 'b') },
        { mesh: mesh('opaqueAreas', 'c', { reversed: true }) },
      ],
    };
    expect(layersOf(tree)).toEqual([]);
  });

  it('认得画在天空里的，只收天体目录里的文件', () => {
    expect(isSkyBound({ children: [{ modifier: 2 }] })).toBe(true);
    expect(isSkyBound({ children: [{}] })).toBe(false);
    expect(bodyFile('res:/dx9/model/celestial/sun/sun_a.red')).toBe(
      'res:/dx9/model/celestial/sun/sun_a.black',
    );
    expect(bodyFile('res:/dx9/model/ship/a.red')).toBeUndefined();
  });
});

describe('颜色条', () => {
  const image = (pixel: number[]) => ({
    format: 'rgba8' as const,
    width: 4,
    height: 1,
    mipmaps: [{ data: Uint8Array.from([pixel, pixel, pixel, pixel].flat()), width: 4, height: 1 }],
  });

  it('按最亮的通道提亮：红色的和白色的提得一样多', () => {
    const red = rampGain(levelsOf(image([128, 0, 0, 255])));
    expect(red).toBeCloseTo(rampGain(levelsOf(image([128, 128, 128, 255]))));
    expect(red).toBeCloseTo(4, 0);
    expect(rampGain(levelsOf(image([1, 1, 1, 255])))).toBe(8);
  });

  it('浮点的贴图转成 8 位，超过 1 的压到 1', () => {
    const buffer = new ArrayBuffer(128 + 16);
    const view = new DataView(buffer);
    view.setUint32(0, 0x44445320, false);
    view.setUint32(12, 1, true);
    view.setUint32(16, 1, true);
    view.setUint32(84, 116, true);
    [0.5, 7, -1, 1].forEach((value, i) => view.setFloat32(128 + i * 4, value, true));
    const { format, mipmaps } = parseDds(buffer);
    expect(format).toBe('rgba8');
    expect([...mipmaps[0]!.data]).toEqual([128, 255, 0, 255]);
  });
});

describe('恒星的镜头光晕', () => {
  it('按恒星外形的名字找光晕', () => {
    const of = (name: string) => flareFile(`res:/dx9/model/celestial/sun/${name}.red`);
    expect(of('sun_yellow_small_01b')).toBe('res:/fisfx/lensflare/yellow_small.black');
    expect(of('sun_blue_kspace_triglavian_01a')).toBe(
      'res:/fisfx/lensflare/sun_kspace_triglavian_01a_fromblue.black',
    );
    expect(flareFile('res:/dx9/model/worldobject/planet/moon.red')).toBeUndefined();
  });

  it('把曲线接到它改的那个参数上，跳过镜头污渍', () => {
    const effect = (file: string, extra = {}) => ({
      effectFilePath: `res:/x/${file}.fx`,
      resources: [{ name: 'TexMap', resourcePath: 'res:/A/Halo.dds' }],
      ...extra,
    });
    const flare = flareOf({
      mesh: {
        geometryResPath: 'res:/A/Flare.gr2',
        additiveAreas: [
          { name: 'Grime', index: 1, effect: effect('LensGrime') },
          {
            name: 'Halo',
            index: 4,
            effect: effect('LensFlare', {
              parameters: [{ name: 'Intensity', value: [2, 0, 1, 0], _id: 7 }],
            }),
          },
        ],
      },
      distanceToEdgeCurves: [
        { _id: 9, keys: [{ time: 0, value: 1, interpolation: 1 }] },
        { _id: 10, keys: [{ time: 0, value: 1, interpolation: 1 }] },
      ],
      bindings: [
        {
          sourceObject: { _ref: 9 },
          destinationObject: { _ref: 7 },
          destinationAttribute: 'value.y',
        },
      ],
    });
    expect(flare).toEqual({
      geometry: 'res:/a/flare.gr2',
      parts: [
        {
          name: 'Halo',
          area: 4,
          params: { Intensity: [2, 0, 1, 0] },
          maps: { TexMap: 'res:/a/halo.dds' },
        },
      ],
      curves: [
        { by: 'edge', keys: [[0, 1, 0, 0, 1]], targets: [{ part: 0, param: 'Intensity', at: 1 }] },
      ],
    });
  });

  it('曲线：两头不变，中间按直线、曲线或不变', () => {
    expect(curveAt([], 1)).toBe(0);
    const keys = (kind: number): [number, number, number, number, number][] => [
      [0, 0, 0, 0, kind],
      [2, 4, 0, 0, kind],
    ];
    expect([-1, 0.5, 9].map((at) => curveAt(keys(1), at))).toEqual([0, 1, 4]);
    expect(curveAt(keys(2), 0.5)).toBeCloseTo(0.625);
    expect(curveAt(keys(0), 1.9)).toBe(0);
  });

  it('被挡住多少：全露、全挡、挡一半', () => {
    const sun = new Vector3(0, 0, -1);
    expect(visibleShare(sun, () => false)).toBe(1);
    expect(visibleShare(sun, () => true)).toBe(0);
    // 大小两个环各挡一半
    const half = visibleShare(sun, (ray) => ray.y < -1e-9);
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.35);
  });

  it('按恒星在屏幕上的位置取值，越远越小', () => {
    expect(curveInputs(0.6, -0.8)).toMatchObject({ edge: 0.8, center: 1, x: 10.6, y: 9.2 });
    expect(flareSize(0)).toBeCloseTo(1.5, 1);
    expect(flareSize(30)).toBeLessThan(flareSize(1));
  });
});

describe('恒星的颜色', () => {
  /** three.js 的 ACESFilmicToneMapping，曝光 1 */
  const toneMapped = (color: Vector3) => {
    const { x, y, z } = color.clone().divideScalar(0.6);
    const fit = (v: number) =>
      (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
    const [r, g, b] = [
      fit(0.59719 * x + 0.35458 * y + 0.04823 * z),
      fit(0.076 * x + 0.90834 * y + 0.01566 * z),
      fit(0.0284 * x + 0.13383 * y + 0.83777 * z),
    ];
    return [
      1.60475 * r! - 0.53108 * g! - 0.07367 * b!,
      -0.10208 * r! + 1.10813 * g! - 0.00605 * b!,
      -0.00327 * r! - 0.07276 * g! + 1.07602 * b!,
    ];
  };

  it('画出来正好是量到的颜色', () => {
    const { surface } = toneOf('res:/dx9/model/celestial/sun/sun_blue_sun_01a.red')!;
    for (const hex of surface) {
      const wanted = new Color(hex);
      const got = toneMapped(beforeToneMapping(wanted));
      [wanted.r, wanted.g, wanted.b].forEach((value, i) => expect(got[i]).toBeCloseTo(value, 3));
    }
  });

  it('太亮的压住，不出现无穷大；特殊的恒星没有', () => {
    const white = beforeToneMapping(new Color(1, 1, 1)).toArray();
    expect(white.every((value) => value > 0 && value < 10)).toBe(true);
    expect(toneOf('res:/dx9/model/worldobject/sun/magnetar.red')).toBeUndefined();
    expect(toneOf(undefined)).toBeUndefined();
  });
});
