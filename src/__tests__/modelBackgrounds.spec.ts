// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { NoColorSpace, RGB_BPTC_SIGNED_Format, RGBA_BPTC_Format, SRGBColorSpace } from 'three';
import { backdropOf, previewSky, reflectionOf } from '../../scripts/model-preview/backdrop.mjs';
import { buildSkies, skyNames } from '../../scripts/model-preview/skies.mjs';
import type { DdsImage } from '@/modules/items/ui/preview/dds';
import { skyTexture } from '@/modules/items/ui/preview/sky';

describe('3D 预览的默认背景', () => {
  it('从预览场景里读出用哪张星云', () => {
    const scene = (resourcePath: string) => ({
      backgroundEffect: { resources: [{ name: 'NebulaMap', resourcePath }] },
    });
    expect(previewSky(scene('res:/dx9/scene/universe/m01_cube.dds'))).toBe(
      'res:/dx9/scene/universe/m01_cube_lowdetail.dds',
    );
    expect(previewSky({})).toBeUndefined();
  });

  it('信息窗口的徽标和光换算成视线方向；没有徽标的只有光', () => {
    const layer = (color: number[], map?: string) => ({
      additiveAreas: [
        {
          effect: {
            effectFilePath: 'res:/fx/ubershader.fx',
            constParameters: [{ name: 'DiffuseColor', value: [...color, 1] }],
            resources: map ? [{ name: 'DiffuseMap1', resourcePath: map }] : [],
          },
        },
      ],
    });
    const glow = { name: 'Flare_01', scaling: [2, 2, 2], mesh: layer([0.2, 0, 0]) };
    const tree = (objects: object[]) => ({
      objects: [
        {
          name: 'Background_Logo',
          objects,
          transformModifiers: [
            {
              _type: 'EveChildModifierSRT',
              scaling: [50, 50, 50],
              translation: [20, -10, -100],
            },
          ],
        },
      ],
    });
    const logo = {
      name: 'Background_Logo_Mesh',
      translation: [0, 0.4, 0],
      mesh: layer([0.3, 0.1, 0], 'res:/logo.dds'),
    };
    expect(backdropOf(tree([logo, glow]))).toEqual({
      logo: { map: 'res:/logo.dds', at: [0.2, 0.1], size: 0.5, color: [0.3, 0.1, 0] },
      glow: { at: [0.2, -0.1], size: 1, color: [0.2, 0, 0] },
    });
    expect(backdropOf(tree([glow]))).not.toHaveProperty('logo');
    expect(backdropOf({})).toBeUndefined();
  });
});

describe('映在船体上的星云', () => {
  const tree = (map: string, factors: number, more = {}) => ({
    objects: [
      {
        name: 'BackgroundNebula_ReflectionOnly',
        objects: [
          {
            mesh: {
              opaqueAreas: [
                {
                  effect: {
                    parameters: [{ name: 'ReflectionFactors', value: [factors, 1, 1, 0], _id: 4 }],
                    resources: [
                      { name: 'ReflectionMap', resourcePath: `res:/dx9/scene/universe/${map}.dds` },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    ],
    ...more,
  });
  const path = (name: string) => `res:/dx9/scene/universe/${name}_lowdetail.dds`;

  it('每个势力一张，强度写在旁边', () => {
    for (const map of ['g01_cube', 'c01_cube', 'm01_cube']) {
      expect(reflectionOf(tree(map, 1.55))).toEqual({ map: path(map), strength: 1.55 });
    }
  });

  it('有曲线绑着的，用最后一个关键帧乘绑定的倍率', () => {
    const curveSets = [
      {
        curves: [{ _id: 9, keys: [{ time: 0 }, { time: 2.5, value: 1.55 }] }],
        bindings: [
          {
            sourceObject: { _ref: 9 },
            destinationObject: { _ref: 4 },
            destinationAttribute: 'value.x',
            scale: 0.7,
          },
        ],
      },
    ];
    expect(reflectionOf(tree('a07_cube', 0, { curveSets }))).toEqual({
      map: path('a07_cube'),
      strength: 1.085,
    });
  });

  it('没有这一层的用备用的', () => {
    expect(reflectionOf({ objects: [] })).toEqual({ map: path('g01_cube'), strength: 1.55 });
  });
});

describe('天空盒贴图的格式', () => {
  const image = (format: DdsImage['format']): DdsImage => {
    const mipmaps = [{ data: new Uint8Array(16), width: 4, height: 4 }];
    return {
      format,
      width: 4,
      height: 4,
      mipmaps,
      faces: Array.from({ length: 6 }, () => mipmaps),
    };
  };

  it('BC6H 是线性的，BC7 是 sRGB 的，别的不认', () => {
    expect(skyTexture(image('bc6h'))).toMatchObject({
      format: RGB_BPTC_SIGNED_Format,
      colorSpace: NoColorSpace,
    });
    expect(skyTexture(image('bc7'))).toMatchObject({
      format: RGBA_BPTC_Format,
      colorSpace: SRGBColorSpace,
    });
    expect(() => skyTexture(image('bc1'))).toThrow('unsupported sky format');
  });
});

describe('天空盒清单', () => {
  const path = (name: string) => `res:/dx9/scene/${name}_lowdetail.dds`;
  const skies = buildSkies(
    [
      path('event/e01_a_cube'),
      path('wormholes/wormhole_class_00'),
      path('wormholes/wormhole_class_03_cube'),
      path('universe/m01_cube'),
      path('universe/ah1_cube'),
      'res:/dx9/scene/universe/m01_cube.dds',
    ],
    skyNames({
      graphics: [
        { graphicID: 1, graphicFile: 'res:/dx9/scene/Universe/m01_cube.red' },
        { graphicID: 2 },
      ],
      mapRegions: [
        { nebulaID: 1, name: { en: 'VR-01' } },
        { nebulaID: 1, name: { en: 'Metropolis', zh: '美特伯里斯' } },
        { nebulaID: 2, name: { en: 'Nowhere' } },
      ],
    }),
  );

  it('只收低清版，按星域、虫洞、其他排', () => {
    expect(skies.map(({ id, kind }) => [id, kind])).toEqual([
      ['m01', 'region'],
      ['wormhole_class_00', 'wormhole'],
      ['wormhole_class_03', 'wormhole'],
      ['ah1', 'other'],
      ['e01_a', 'other'],
    ]);
  });

  it('名称用星域的，任务用的编号星域不算；虫洞用等级', () => {
    expect(skies.map(({ names }) => names.map(({ en }) => en))).toEqual([
      ['Metropolis'],
      ['Thera'],
      ['C3'],
      [],
      [],
    ]);
  });
});
