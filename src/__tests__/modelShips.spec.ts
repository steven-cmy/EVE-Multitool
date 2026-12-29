// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildModels } from '../../scripts/model-preview/models.mjs';
import {
  areaMaterials,
  buildRecipe,
  defaultParts,
  mergeHulls,
} from '../../scripts/model-preview/recipe.mjs';
import { slim } from '../../scripts/model-preview/sde.mjs';

const sky = 'res:/dx9/scene/universe/m02_cube_lowdetail.dds';

describe('哪些物品有模型', () => {
  const graphic = (graphicID: number, sofHullName?: string) => ({
    graphicID,
    sofHullName,
    sofFactionName: 'amarrbase',
    sofRaceName: 'amarr',
  });
  const type = (typeID: number, groupID: number, rest = {}) => ({
    typeID,
    groupID,
    graphicID: typeID,
    published: true,
    name: { en: String(typeID) },
    ...rest,
  });
  const models = buildModels({
    types: [
      type(1, 25, { raceID: 4 }),
      type(2, 25, { published: false }),
      type(3, 25),
      type(4, 30),
      type(5, 25, { factionID: 500019, raceID: 4 }),
      ...[1, 2, 3, 4].map((slot) => type(20 + slot, 20)),
    ],
    groups: [
      { groupID: 25, categoryID: 6 },
      { groupID: 20, categoryID: 32, name: { en: 'slot' } },
      { groupID: 30, categoryID: 7 },
    ],
    graphics: [
      graphic(1, 'asc1_t3'),
      graphic(2, 'af1_t1'),
      graphic(3),
      graphic(4, 'gun'),
      graphic(5, 'sb1_t1'),
      ...[1, 2, 3, 4].map((slot) => graphic(20 + slot, `asc1_t3_s${slot}v3`)),
    ],
  });

  it('只收已发布、有船体配方的舰船和子系统', () => {
    expect([...models.keys()]).toEqual([1, 5, 21, 22, 23, 24]);
  });

  it('没发布的只收星门和空间站', () => {
    const row = (typeID: number, groupID: number) =>
      type(typeID, groupID, { graphicID: 1, published: false });
    const found = buildModels({
      types: [row(1, 10), row(2, 15), row(3, 25)],
      groups: [10, 15, 25].map((groupID) => ({ groupID, categoryID: 2 })),
      graphics: [graphic(1, 'gate')],
    });
    expect([...found.keys()]).toEqual([1, 2]);
  });

  it('背景按势力，没有势力的按种族', () => {
    expect(models.get(1)!.backdrop).toBe('amarr');
    expect(models.get(5)!.backdrop).toBe('sansha');
    expect(models.get(21)!.backdrop).toBe('none');
  });

  it('四个子系统位都有的船能选子系统', () => {
    expect(models.get(1)!.slots?.map((slot) => slot.options)).toEqual(
      [1, 2, 3, 4].map((slot) => [{ id: 20 + slot, variant: 3, name: { en: String(20 + slot) } }]),
    );
    expect(models.get(5)!.slots).toBeUndefined();
  });

  it('物品表只留用得到的字段，别的表不动', () => {
    expect(JSON.parse(slim('groups', '{"groupID":1,"categoryID":6,"anchored":false}\n'))).toEqual({
      groupID: 1,
      categoryID: 6,
    });
    expect(slim('skins', '{"skinID":1}')).toBe('{"skinID":1}');
  });
});

describe('三级战略巡洋舰的子系统', () => {
  const part = (slot: number, variant: number) => ({
    name: `x_t3_s${slot}v${variant}`,
    geometryResFilePath: `res:/x/x_t3_s${slot}v${variant}/x_t3_s${slot}v${variant}.gr2`,
    opaqueAreas: [{ index: 0 }, { index: 1 }],
    decalSets: [{ items: [{ position: [0, 0, 1], meshIndex: 1 }] }],
    spotlightSets: [{ items: [{ transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1] }] }],
    booster: { items: [{ transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }] },
    locatorSets: [
      { name: 'next_subsystem', locators: [{ position: [0, 0, 10] }] },
      { name: 'damage', locators: [{ position: [1, 0, 0] }] },
    ],
  });
  const { hull, offsets } = mergeHulls([part(1, 3), part(2, 1), part(3, 2), part(4, 2)]);

  it('用拼好的那一份模型', () => {
    expect(hull.geometryResFilePath).toBe('res:/x/x_t3_all/x_t3_3122.gr2');
  });

  it('后一个接在前一个的后面，分区编号接着数', () => {
    expect(offsets.map((at) => at[2])).toEqual([0, 10, 20, 30]);
    expect(hull.opaqueAreas!.map((area) => area.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const decals = hull.decalSets!.flatMap((set) => set.items as Record<string, unknown>[]);
    expect(decals.map((decal) => [decal.part, decal.meshIndex, decal.position])).toEqual([
      [0, 1, [0, 0, 1]],
      [1, 3, [0, 0, 11]],
      [2, 5, [0, 0, 21]],
      [3, 7, [0, 0, 31]],
    ]);
    const lamps = hull.spotlightSets!.flatMap((set) => set.items as { transform: number[] }[]);
    expect(lamps.map((lamp) => lamp.transform[14])).toEqual([5, 15, 25, 35]);
  });

  it('同名的位置组合成一组', () => {
    const damage = hull.locatorSets!.filter((set) => set.name === 'damage');
    expect(damage).toHaveLength(1);
    expect(damage[0]!.locators).toHaveLength(4);
  });

  it('默认用哪四种看贴图', () => {
    const textures = [3, 1, 2, 2].map((variant, i) => ({
      resFilePath: `res:/x/x_t3_s${i + 1}v${variant}_a.dds`,
    }));
    expect(defaultParts({ opaqueAreas: [{ textures }] })).toEqual([3, 1, 2, 2]);
  });
});

describe('各种分区和发光贴花', () => {
  const faction = {
    areaTypes: { Primary: { material1: 'a', material2: 'None' } },
    colorSet: { Primary: [1, 0, 0, 1], Hull: [1, 1, 1, 1] },
    visibilityGroupSet: { visibilityGroups: [{ str: 'primary' }] },
  };
  const recipe = buildRecipe(
    {
      name: 'ship',
      geometryResFilePath: 'res:/ship.gr2',
      opaqueAreas: [{ index: 0 }],
      decalAreas: [{ index: 1 }],
      transparentAreas: [{ index: 2 }],
      additiveAreas: [
        {
          index: 3,
          textures: [{ name: 'LayerMaskMap', resFilePath: 'res:/mask.dds' }],
          parameters: [
            { name: 'FresnelFactors', value: [0.1, 3, 0, 0] },
            { name: 'Layer1Scroll', value: [1, 2, 0, 0] },
          ],
        },
      ],
      decalSets: [
        {
          items: [
            {
              usage: 5,
              meshIndex: 1,
              indexBuffers: [{ indexBuffer: [0, 1, 2] }],
              parameters: [
                { name: 'DecalGlowColor', value: [0.5, 1, 0, 1] },
                { name: 'DecalIntensityData', value: [2, 0, 0, 0] },
              ],
            },
          ],
        },
      ],
    },
    faction,
    {},
    { sky, generic: {} },
  );

  it('镂空、半透明和只发光的分区分开', () => {
    expect(recipe.areas.map((area) => [area.index, area.surface])).toEqual([
      [0, undefined],
      [1, 'clip'],
      [2, 'glass'],
    ]);
    expect(recipe.energy).toMatchObject([
      {
        index: 3,
        textures: { layerMask: 'res:/mask.dds' },
        fresnel: [0.1, 3],
        layers: [
          { scale: [1, 1], scroll: [1, 2] },
          { scale: [1, 1], scroll: [0, 0] },
        ],
      },
    ]);
  });

  it('发光贴花的颜色乘上强度', () => {
    expect(recipe.decals).toMatchObject([{ kind: 'glow', area: 1, glow: [1, 2, 0] }]);
  });

  it('写成 None 的材质当作没有', () => {
    expect(areaMaterials(faction, {}, undefined, { a: {}, None: {} })).toEqual([
      'a',
      undefined,
      undefined,
      undefined,
    ]);
  });
});
