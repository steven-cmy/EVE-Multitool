// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { areaMaterials, buildRecipe, variantPath } from '../../scripts/model-preview/recipe.mjs';
import { buildSkins } from '../../scripts/model-preview/skins.mjs';

const look = { materials: ['m1', undefined, 'm3', 'm4'], patternMaterials: ['p1', undefined] };
const faction = {
  areaTypes: {
    Primary: { material1: 'a', material2: 'b', material3: 'c', material4: 'd' },
    Glass: { material4: 'glass' },
  },
};

const tables = {
  skins: [
    { skinID: 1, skinMaterialID: 10, types: [587, 588], visibleTranquility: true },
    { skinID: 2, skinMaterialID: 10, types: [587], visibleTranquility: false },
    { skinID: 3, skinMaterialID: 10, types: [588], visibleTranquility: true },
  ],
  skinLicenses: [
    { licenseTypeID: 100, skinID: 1 },
    { licenseTypeID: 101, skinID: 1 },
    { licenseTypeID: 102, skinID: 3 },
  ],
  skinMaterials: [{ skinMaterialID: 10, materialSetID: 20, displayName: { zh: '克鲁夏' } }],
  graphicMaterialSets: [
    { materialSetID: 20, sofFactionName: 'krusual', material1: 'm1', sofPatternName: 'stripes' },
  ],
};

describe('涂装数据', () => {
  const { skins, licenses } = buildSkins(tables, [587]);

  it('只收有模型的船、宁静服务器上看得到的涂装', () => {
    expect([...skins.keys()]).toEqual([1]);
    expect(skins.get(1)).toMatchObject({
      ships: [587],
      name: { zh: '克鲁夏' },
      look: {
        faction: 'krusual',
        pattern: 'stripes',
        materials: ['m1', undefined, undefined, undefined],
      },
    });
  });

  it('同一款涂装的几种许可证都认', () => {
    expect(licenses).toEqual({ 100: { ships: [587], skin: 1 }, 101: { ships: [587], skin: 1 } });
  });
});

describe('一款涂装适用几艘船', () => {
  it('有模型的船都列出来', () => {
    const { licenses } = buildSkins(tables, [587, 588]);
    expect(licenses[100]).toEqual({ ships: [587, 588], skin: 1 });
  });
});

describe('涂装的材质', () => {
  it('涂装指定的优先，没写的用势力的；屏蔽的分区不换', () => {
    const names = ['m1', 'm3', 'm4', 'a', 'b', 'c', 'd', 'glass'];
    const all = Object.fromEntries(names.map((name) => [name, {}]));
    expect(areaMaterials(faction, {}, look, all)).toEqual(['m1', 'b', 'm3', 'm4']);
    expect(areaMaterials(faction, { areaType: 1, blockedMaterials: 15 }, look, all)).toEqual([
      'a',
      'b',
      'c',
      'glass',
    ]);
    expect(areaMaterials(faction, { blockedMaterials: 12 }, look, all)).toEqual([
      'm1',
      'b',
      'c',
      'd',
    ]);
  });

  it('换用子目录里的贴图', () => {
    expect(variantPath('res:/mf4/mf4_t1_m.dds', 'navy')).toBe('res:/mf4/navy/mf4_t1_navy_m.dds');
    expect(variantPath('res:/mf4/mf4_t1_m.dds', 'None')).toBe('res:/mf4/mf4_t1_m.dds');
    expect(variantPath('res:/mf4/mf4_t1_m.dds')).toBe('res:/mf4/mf4_t1_m.dds');
  });
});

describe('涂装的图案', () => {
  const hull = {
    geometryResFilePath: 'res:/ship.gr2',
    name: 'ship',
    opaqueAreas: [{ shader: 'quad.fx' }, { shader: 'glass.fx', areaType: 1 }],
  };
  const generic = {
    areaShaders: [
      { shader: 'quad.fx', defaultTextures: [{ name: 'PatternMask1Map' }] },
      { shader: 'glass.fx', defaultTextures: [{ name: 'DustNoiseMap' }] },
    ],
  };
  const layer = (file: string, more = {}) => ({ textureResFilePath: `res:/${file}`, ...more });
  const pattern = {
    layer1: layer('1.dds', { materialSource: 4, projectionTypeU: 1, isTargetMtl1: false }),
    layer2: layer('2.dds', { materialSource: 2, projectionTypeV: 2 }),
    projections: [
      { name: 'other', transformLayer1: {} },
      {
        name: 'ship',
        transformLayer1: { position: [1, 2, 3], isMirrored: true },
        transformLayer2: { scaling: [2, 2, 2] },
      },
    ],
  };
  const materials = { p1: { parameters: [{ name: 'Gloss', value: [0.7] }] } };
  const build = (scene: object) =>
    buildRecipe(hull, faction, materials, {
      sky: 'res:/dx9/scene/universe/m02_cube_lowdetail.dds',
      generic,
      ...scene,
    });

  it('按船体各自的位置投两层；玻璃不画图案', () => {
    const recipe = build({ look, pattern });
    expect(recipe.areas.map((area) => area.patterned)).toEqual([true, false]);
    expect(recipe.pattern).toMatchObject([
      {
        texture: 'res:/1.dds',
        position: [1, 2, 3],
        mirrored: true,
        wrap: ['clamp', 'repeat'],
        material: { gloss: 0.7 },
        targets: [0, 1, 1, 1],
      },
      { scaling: [2, 2, 2], mirrored: false, wrap: ['repeat', 'border'], material: 2 },
    ]);
  });

  it('同一种船体写了两遍的，用后面那份', () => {
    const again = { name: 'ship', transformLayer1: { position: [7, 7, 7] } };
    const doubled = { ...pattern, projections: [...pattern.projections, again] };
    expect(build({ look, pattern: doubled }).pattern).toMatchObject([{ position: [7, 7, 7] }]);
  });

  it('原版、图案里没有这艘船时不画', () => {
    expect(build({}).pattern).toEqual([]);
    expect(build({ look, pattern: { ...pattern, projections: [] } }).pattern).toEqual([]);
  });
});
