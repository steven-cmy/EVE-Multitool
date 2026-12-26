import { describe, expect, it } from 'vitest';
import { simpleGeometry } from '@/modules/items/ui/preview/simple/SimpleModels';
import { buildSimple, lowPath } from '../../scripts/model-preview/simple.mjs';

const HULL = {
  geometryResFilePath: 'res:/gate/csg.gr2',
  opaqueAreas: [
    {
      index: 0,
      count: 1,
      textures: [
        { name: 'AlbedoMap', resFilePath: 'res:/gate/csg_a.dds' },
        { name: 'NormalMap', resFilePath: 'res:/gate/csg_n.dds' },
        { name: 'DirtMap', resFilePath: 'res:/gate/missing.dds' },
      ],
    },
  ],
};
const FACTION = { areaTypes: { Primary: { material1: 'paint' } } };

const build = (files: string[]) => {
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
  );
  return result.then((found) => ({ ...found, read }));
};

describe('低精度模型', () => {
  it('文件名带 _lowdetail', () => {
    expect(lowPath('res:/a.b/csg_a.dds')).toBe('res:/a.b/csg_a_lowdetail.dds');
  });

  it('有低精度的用低精度的，没有的用原来的，客户端里没有的贴图去掉', async () => {
    const { json, read } = await build([
      'res:/gate/csg.gr2',
      'res:/gate/csg_lowdetail.gr2',
      'res:/gate/csg_a.dds',
      'res:/gate/csg_a_lowdetail.dds',
      'res:/gate/csg_n.dds',
    ]);
    expect(json.areas[0]!.textures).toEqual({
      albedo: 'res:/gate/csg_a_lowdetail.dds',
      normal: 'res:/gate/csg_n.dds',
    });
    expect(read).toContain('res:/gate/csg_lowdetail.gr2');
    expect(read).not.toContain('res:/gate/csg.gr2');
  });

  it('模型文件不在客户端里时报错，不给空模型', async () => {
    await expect(build([])).rejects.toThrow('csg.gr2');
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
