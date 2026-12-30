import { describe, expect, it } from 'vitest';
import { simpleGeometry } from '@/modules/items/ui/preview/simple/SimpleModels';
import { ballFile, ballOf, shrinkDds } from '../../scripts/model-preview/balls.mjs';
import { buildSimple, lowPath } from '../../scripts/model-preview/simple.mjs';

const HULL = {
  geometryResFilePath: 'res:/gate/csg.gr2',
  opaqueAreas: [
    {
      index: 0,
      count: 1,
      textures: [
        { name: 'AlbedoMap', resFilePath: 'res:/gate/csg_a.dds' },
        { name: 'MaterialMap', resFilePath: 'res:/gate/csg_m.dds' },
        { name: 'NormalMap', resFilePath: 'res:/gate/csg_n.dds' },
      ],
    },
  ],
};
const FACTION = { areaTypes: { Primary: { material1: 'paint', material2: 'gone' } } };

const build = (files: string[], size = 100, roomy = false) => {
  const read: string[] = [];
  const known = [
    ...files,
    'res:/dx9/model/spaceobjectfactory/hulls/csg.black',
    'res:/dx9/model/spaceobjectfactory/factions/base.black',
    'res:/dx9/model/spaceobjectfactory/materials/paint.black',
  ];
  const result = buildSimple(
    { sofHullName: 'csg', sofFactionName: 'base' },
    {
      bytes: async () => size,
      has: async (name) => known.includes(name),
      read: async (name) => {
        read.push(name);
        return known.includes(name) ? new TextEncoder().encode(name) : undefined;
      },
      decodeBlack: (body) => {
        const name = new TextDecoder().decode(body);
        return name.includes('/hulls/') ? HULL : name.includes('/factions/') ? FACTION : {};
      },
      decodeGeometry: (body) => ({ data: body, info: {} }),
    },
    roomy,
  );
  return result.then((found) => ({ ...found, read }));
};

describe('低精度模型', () => {
  it('文件名带 _lowdetail', () => {
    expect(lowPath('res:/a.b/csg_a.dds')).toBe('res:/a.b/csg_a_lowdetail.dds');
  });

  it('只要基础颜色和材质两张，有低精度的用低精度的，没有的用原来的', async () => {
    const { json, read } = await build([
      'res:/gate/csg.gr2',
      'res:/gate/csg_lowdetail.gr2',
      'res:/gate/csg_a.dds',
      'res:/gate/csg_a_lowdetail.dds',
      'res:/gate/csg_m.dds',
      'res:/gate/csg_n.dds',
    ]);
    expect(json!.areas[0]!.textures).toEqual({
      albedo: 'res:/gate/csg_a_lowdetail.dds',
      material: 'res:/gate/csg_m.dds',
    });
    expect(read).toContain('res:/gate/csg_lowdetail.gr2');
    expect(read).not.toContain('res:/gate/csg.gr2');
    // 客户端里没有的材质不去读，也不因为它打不开
    expect(read.some((name) => name.includes('gone'))).toBe(false);
  });

  it('模型文件不在客户端里时报错，不给空模型', async () => {
    await expect(build([])).rejects.toThrow('csg.gr2');
  });

  it('太大的不用，也不下载；内存够的电脑放宽到 40 MB', async () => {
    const file = ['res:/gate/csg.gr2'];
    const big = await build(file, 36_400_000);
    expect(big).not.toHaveProperty('json');
    expect(big.read).not.toContain(file[0]);
    expect(await build(file, 36_400_000, true)).toHaveProperty('json');
    expect(await build(file, 41_000_000, true)).not.toHaveProperty('json');
  });

  it('按分区切三角形，跳过骨骼编号', () => {
    const [vertices, indices] = [3, 6];
    const data = new ArrayBuffer(vertices * 13 * 4 + indices * 4);
    new Uint32Array(data, vertices * 13 * 4).set([0, 1, 2, 2, 1, 0]);
    const geometry = simpleGeometry(
      {
        vertices,
        indices,
        areas: [
          { start: 0, count: 1 },
          { start: 1, count: 1 },
        ],
      },
      data,
      [{ index: 1, count: 1 }],
    );
    expect([...geometry.index!.array]).toEqual([0, 1, 2, 2, 1, 0]);
    expect(geometry.groups).toEqual([{ start: 3, count: 3, materialIndex: 0 }]);
  });
});

describe('行星和恒星的贴图', () => {
  const recipe = (effectFilePath: string, rest: object) => ({
    children: [{ mesh: { opaqueAreas: [{ effect: { effectFilePath, ...rest } }] } }],
  });

  it('只认天体目录里的文件', () => {
    expect(ballFile('res:/dx9/model/WorldObject/Planet/Moon/Moon01_H.dds')).toBeTruthy();
    expect(ballFile('res:/dx9/model/celestial/sun/sun_yellow_01a.red')).toMatch(/\.black$/);
    expect(ballFile('res:/dx9/model/celestial/sun/../../a.red')).toBeUndefined();
    expect(ballFile(undefined)).toBeUndefined();
  });

  it('花纹用这颗自己的，颜色取自配方，超过 1 的压回来', () => {
    const tree = recipe('res:/x/LavaPlanet.fx', {
      constParameters: [
        { name: 'LavaColor1', value: [50, 25, 0, 1] },
        { name: 'Mid', value: [0.1, 0, 0, 1] },
        { name: 'High', value: [0.2, 0.2, 0.2, 1] },
      ],
    });
    expect(ballOf(tree, 'res:/h.dds')).toEqual({
      kind: 'lava',
      map: 'res:/h.dds',
      tints: [
        [1, 0.5, 0],
        [0.1, 0, 0],
        [0.2, 0.2, 0.2],
      ],
    });
    expect(ballOf(tree)).toBeUndefined();
    expect(ballOf({}, 'res:/h.dds')).toBeUndefined();
  });

  it('没有水的温和行星，低处用植被的颜色', () => {
    const low = (level: number) =>
      ballOf(
        recipe('res:/x/earthlikeplanet.fx', {
          parameters: [
            { name: 'CoverageFactors', value: [level, 0, 0, 0] },
            { name: 'WaterColor', value: [0, 0, 1, 1] },
            { name: 'VegetationTint', value: [0, 1, 0, 1] },
          ],
        }),
        'res:/h.dds',
      )?.tints[0];
    expect(low(0.001)).toEqual([0, 1, 0]);
    expect(low(0.5)).toEqual([0, 0, 1]);
  });

  it('恒星用配方里的表面贴图', () => {
    const tree = recipe('res:/x/sunsurface.fx', {
      resources: [
        { name: 'FlowMap', resourcePath: 'res:/s.dds' },
        { name: 'ColorRampMap', resourcePath: 'res:/r.dds' },
      ],
    });
    expect(ballOf(tree)).toMatchObject({ kind: 'star', map: 'res:/s.dds', ramp: 'res:/r.dds' });
  });

  it('只留小的几级缩小图', () => {
    const [side, mips] = [8, 4];
    const body = new Uint8Array(128 + 64 + 16 + 4 + 1);
    const head = new DataView(body.buffer);
    for (const [at, value] of [
      [0, 0x20534444],
      [12, side],
      [16, side],
      [28, mips],
      [88, 8],
    ] as const) {
      head.setUint32(at, value, true);
    }
    body.fill(7, 128 + 64);
    const small = shrinkDds(body, 4);
    const next = new DataView(small.buffer);
    expect([12, 16, 28].map((at) => next.getUint32(at, true))).toEqual([4, 4, 3]);
    expect([...small.subarray(128)]).toEqual(Array(21).fill(7));
    expect(shrinkDds(body, 8)).toBe(body);
  });

  describe('DX10 头的贴图', () => {
    /** 16×16，三级：16、4、1 块 */
    const dx10 = (format: number, block: number, more: [number, number][] = []) => {
      const body = new Uint8Array(148 + 21 * block).map((_, i) => i % 251);
      const head = new DataView(body.buffer);
      for (const [at, value] of [
        [0, 0x20534444],
        [12, 16],
        [16, 16],
        [28, 3],
        [84, 0x30315844],
        [112, 0],
        [128, format],
        [132, 3],
        [136, 0],
        [140, 1],
        ...more,
      ] as [number, number][]) {
        head.setUint32(at, value, true);
      }
      return body;
    };

    it.each([
      [98, 16],
      [83, 16],
      [80, 8],
    ])('格式 %i 留下整个 148 字节的头', (format, block) => {
      const body = dx10(format, block);
      const small = shrinkDds(body, 8);
      const next = new DataView(small.buffer);
      expect([12, 16, 28].map((at) => next.getUint32(at, true))).toEqual([8, 8, 2]);
      expect(small.subarray(128, 148)).toEqual(body.subarray(128, 148));
      expect(small.subarray(148)).toEqual(body.subarray(148 + 16 * block));
    });

    it.each([
      ['不认识的格式', [[128, 28]]],
      ['立体的', [[132, 4]]],
      ['立方体的', [[136, 4]]],
      ['几张叠在一起的', [[140, 2]]],
    ] as [string, [number, number][]][])('%s 原样返回', (_, more) => {
      const body = dx10(98, 16, more);
      expect(shrinkDds(body, 8)).toBe(body);
    });
  });
});
