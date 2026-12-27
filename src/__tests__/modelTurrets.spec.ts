// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildModels } from '../../scripts/model-preview/models.mjs';
import { mergeHulls } from '../../scripts/model-preview/recipe.mjs';
import { turretFile } from '../../scripts/model-preview/models.mjs';
import { mountsOf, turretArea, turretMaterials } from '../../scripts/model-preview/turrets.mjs';

const color = (value: number[]) => ({ parameters: [{ name: 'DiffuseColor', value }] });
const faction = {
  areaTypes: { Primary: { material1: 'a', material2: 'b', material3: 'c', material4: 'd' } },
  colorSet: { Hull: [5, 2, 1, 1] },
  materialUsageMtl1: 2,
  materialUsageMtl3: 0,
};
const tree = {
  bottomClipHeight: -0.5,
  turretEffect: {
    constParameters: [
      { name: 'Mtl1DiffuseColor', value: [1, 1, 1, 1] },
      { name: 'Mtl2Gloss', value: [0.25, 0, 0, 0] },
      { name: 'GeneralGlowColor', value: [0, 0, 3, 1] },
    ],
    resources: [{ name: 'AlbedoMap', resourcePath: 'res:/a.dds' }],
  },
};

describe('装备的模型', () => {
  it('只收装在外面的装备，弹药的命中效果不算', () => {
    expect(turretFile('res:/dx9/model/Turret/auto/auto_t1.red')).toBe(
      'res:/dx9/model/turret/auto/auto_t1',
    );
    expect(
      turretFile('res:/dx9/model/turret/launcher/heavy/heavy_impact_nova.red'),
    ).toBeUndefined();
    expect(turretFile('res:/fisfx/module/smartbomb.red')).toBeUndefined();
    expect(turretFile(undefined)).toBeUndefined();
  });

  it('清单里有已发布的炮台', () => {
    const row = { published: true, graphicID: 1, name: { en: 'Gun' } };
    const models = buildModels({
      types: [
        { ...row, typeID: 1, groupID: 5 },
        { ...row, typeID: 2, groupID: 5, published: false },
        { ...row, typeID: 3, groupID: 6 },
      ],
      groups: [
        { groupID: 5, categoryID: 7 },
        { groupID: 6, categoryID: 9 },
      ],
      graphics: [{ graphicID: 1, graphicFile: 'res:/dx9/model/turret/a.red' }],
    });
    expect([...models.keys()]).toEqual([1]);
    expect(models.get(1)?.turret).toBe('res:/dx9/model/turret/a');
  });

  it('四种材质按势力写的顺序换，没写的不换', () => {
    const all = { a: {}, b: {}, c: {}, d: {} };
    expect(turretMaterials(faction, undefined, all)).toEqual(['c', 'b', 'a', 'd']);
  });

  it('配色用势力的，势力材质没写的用模型自带的；没有势力时全用自带的', () => {
    const area = turretArea(tree, 2, {
      faction,
      materials: { c: color([0.5, 0, 0]), b: color([0, 0.5, 0]) },
    });
    expect(area).toMatchObject({ index: 0, count: 2, cut: -0.5, glow: [5, 2, 1] });
    expect(area.materials[0]!.diffuse).toEqual([0.5, 0, 0]);
    expect(area.materials[1]).toMatchObject({ diffuse: [0, 0.5, 0], gloss: 0.25 });
    expect(area.textures).toEqual({ albedo: 'res:/a.dds' });

    const own = turretArea(tree, 1, {});
    expect(own.materials[0]!.diffuse).toEqual([1, 1, 1]);
    expect(own.glow).toEqual([0, 0, 3]);
  });

  it('安装位置：三级战略巡洋舰的各个子系统合在一起，后面的跟着往后移', () => {
    const at = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
    const part = (n: number, mount: string) => ({
      name: `hull_s${n}v1`,
      geometryResFilePath: `res:/hull/hull_s${n}v1/hull_s${n}v1.gr2`,
      locatorSets: [{ name: 'next_subsystem', locators: [{ position: [10, 0, 0] }] }],
      locatorTurrets: [{ name: mount, transform: at(1) }, { name: 'locator_audio' }],
    });
    const { hull } = mergeHulls([part(1, 'locator_turret_3a'), part(2, 'locator_turret_4a')]);
    expect(mountsOf(hull)).toEqual([
      { name: 'locator_turret_3a', prefix: 'locator_turret_', number: 3, transform: at(1) },
      { name: 'locator_turret_4a', prefix: 'locator_turret_', number: 4, transform: at(11) },
    ]);
  });
});
