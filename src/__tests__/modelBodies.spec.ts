import { describe, expect, it } from 'vitest';
import { bodyFile, isSkyBound, layersOf } from '../../scripts/model-preview/bodies.mjs';
import { parseDds } from '@/modules/items/ui/preview/dds';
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
