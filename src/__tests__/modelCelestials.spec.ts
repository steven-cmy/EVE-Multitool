import { describe, expect, it, vi } from 'vitest';
import { ballFile } from '../../scripts/model-preview/balls.mjs';
import { createCelestials } from '../../scripts/model-preview/celestials.mjs';

vi.mock('../../scripts/model-preview/decode.mjs', () => ({
  decodeBlack: (body: Uint8Array) => JSON.parse(new TextDecoder().decode(body)),
  decodeGeometry: (data: Uint8Array) => ({ data, info: {} }),
}));

const PLANET = 'res:/dx9/model/worldobject/planet/moon/moon.black';
const HEIGHT = 'res:/dx9/model/worldobject/planet/moon/a_h.dds';
const moon = {
  effectChildren: [
    {
      mesh: {
        geometryResPath: 'res:/ball.gr2',
        opaqueAreas: [
          {
            effect: {
              effectFilePath: 'res:/x/SimpleMoon.fx',
              parameters: [{ name: 'Ramp1', value: [1, 1, 1, 1] }],
              resources: [
                { name: 'Here', resourcePath: 'res:/here.dds' },
                { name: 'Gone', resourcePath: 'res:/gone.dds' },
              ],
            },
          },
        ],
      },
    },
  ],
};

const setup = () => {
  const files: Record<string, object> = { [PLANET]: moon, 'res:/here.dds': {} };
  return createCelestials({
    has: async (name) => name.toLowerCase() in files,
    read: async (name) => {
      const found = files[name.toLowerCase()];
      return found && new TextEncoder().encode(JSON.stringify(found));
    },
    size: async () => 1,
  });
};

describe('在浏览器里解码天体', () => {
  it('SDE 写的是 .red，读的是 .black；去掉客户端里没有的贴图', async () => {
    const { file, layers, heights, flare } = await setup().body(PLANET.replace('.black', '.red'), [
      HEIGHT,
      undefined,
    ]);
    expect(file).toBe(PLANET);
    expect(layers).toHaveLength(1);
    expect(layers[0]!.maps).toEqual({ Here: 'res:/here.dds' });
    expect(heights).toEqual([HEIGHT, null]);
    expect(flare).toBeUndefined();
  });

  it('地图上的球用自己的花纹和配方里的颜色', async () => {
    const ball = await setup().ball(PLANET, HEIGHT);
    // 吉他 IV 第 4 颗卫星的配方文件名里有连字符
    expect(ballFile('res:/dx9/model/WorldObject/Planet/Moon/p_moon_Jita4-4.red')).toBeDefined();
    expect(ball).toMatchObject({ kind: 'height', map: HEIGHT });
    expect(ball.tints[2]).toEqual([1, 1, 1]);
  });

  it('不是天体、没有船体配方的报错', async () => {
    const { body, ball, simple } = setup();
    await expect(body('res:/dx9/model/ship/a.black')).rejects.toThrow('not a star');
    await expect(ball(undefined)).rejects.toThrow('no texture');
    await expect(simple({ graphicID: 1 })).rejects.toThrow('no hull');
  });
});
