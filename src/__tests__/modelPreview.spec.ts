// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { previewModules } from '../../scripts/model-preview/plugin.mjs';
import { buildRecipe, materialNames } from '../../scripts/model-preview/recipe.mjs';
import { byFolder, parseResourceIndex } from '../../scripts/model-preview/resources.mjs';

const texture = (name: string, file: string) => ({ name, resFilePath: `res:/${file}` });
const surface = { indexBuffers: [{ indexBuffer: [0, 1, 2] }, { indexBuffer: [3, 4, 5] }] };

const faction = {
  areaTypes: {
    Primary: { material1: 'a', material2: 'b', material3: 'c', material4: 'd' },
    Glass: { material4: 'glass', colorType: 13 },
  },
  colorSet: { Primary: [1, 0, 0, 1], Hull: [5, 2, 1, 1], Glass: [0, 0, 1, 1], Red: [0.5, 0, 0, 1] },
  logoSet: { Primary: { textures: [texture('DecalAlbedoMap', 'logo_a.dds')] } },
  visibilityGroupSet: { visibilityGroups: [{ str: 'primary' }, { str: 'race' }] },
};

const hull = {
  geometryResFilePath: 'res:/ship.gr2',
  opaqueAreas: [
    { shader: 'quad/quadv5.fx', textures: [texture('AlbedoMap', 'a.dds')] },
    { index: 1, shader: 'quad/quadheatv5.fx' },
    { index: 4, areaType: 1, shader: 'quad/quadglassv5.fx' },
  ],
  decalSets: [
    {
      items: [
        { name: 'kill', usage: 1, glowColorType: 7, ...surface },
        { name: 'logo', usage: 6, ...surface },
        { name: 'number', ...surface, textures: [texture('DecalTransparencyMap', 't.dds')] },
        { name: 'hole', usage: 2, ...surface },
        { name: 'nowhere', indexBuffers: [] },
      ],
    },
    { visibilityGroup: 'race', items: [{ name: 'race stripe', ...surface }] },
    { visibilityGroup: 'police', items: [{ name: 'police', ...surface }] },
  ],
  spriteSets: [
    { items: [{ position: [1, 2, 3], colorType: 7, intensity: 2, blinkRate: 0 }, {}] },
    { visibilityGroup: 'police', items: [{}] },
  ],
  booster: {
    items: [
      { transform: [1, 2, 3], atlasIndex0: 3, lightScale: 0.5 },
      { transform: [4], hasTrail: false },
    ],
  },
  bannerSets: [
    {
      banners: [
        { usage: 0 },
        { usage: 1, position: [4, 5, 6] },
        { usage: 3 },
        { name: 'no usage' },
      ],
    },
  ],
};

const race = {
  booster: {
    shape0: { color: [15, 8, 5, 0], noiseSpeed: 6, noiseFrequency: [1, 2, 3, 4] },
    gradient0ResPath: 'res:/g0.dds',
    gradient1ResPath: 'res:/g1.dds',
    warpShape0: { color: [9, 13, 12, 0] },
    glowScale: 10,
    symHaloScale: 7,
    lightRadius: 10,
    lightWarpRadius: 15,
    lightColor: [0.6, 0.4, 0.2, 0],
    lightWarpColor: [0.3, 0.6, 1, 0],
    lightFlickerAmplitude: 0.2,
    lightFlickerFrequency: 40,
    trailColor: [9, 6, 3, 1],
    shapeAtlasResPath: 'res:/shape.dds',
    shapeAtlasCount: 8,
  },
};
const generic = {
  resPathDefaultCorp: 'res:/corp.dds',
  resPathDefaultAlliance: 'res:/alliance.dds',
  bannerShader: {
    defaultTextures: [
      texture('Layer1Map', 'noise.dds'),
      texture('Layer2Map', 'pulse.dds'),
      texture('MaskMap', 'lines.dds'),
    ],
    defaultParameters: [
      { name: 'LayerScroll', value: [10, 0, 1, -0.3] },
      { name: 'Color', value: [1.4, 1.5, 1.8, 1] },
    ],
  },
};

describe('3D 预览的配方', () => {
  const materials = {
    a: {
      parameters: [
        { name: 'DiffuseColor', value: [0.1, 0.2, 0.3, 1] },
        { name: 'Gloss', value: [0.7, 0, 0, 0] },
      ],
    },
  };
  const recipe = buildRecipe(hull, faction, materials, {
    race,
    sky: 'res:/dx9/scene/universe/m02_cube_lowdetail.dds',
    generic,
  });

  it('徽标的全息投影取自通用配方；配方里没有就不带', () => {
    expect(recipe.hologram).toEqual({
      noise: 'res:/noise.dds',
      pulse: 'res:/pulse.dds',
      lines: 'res:/lines.dds',
      noiseScale: [1, 1, 0, 0],
      pulseScale: [1, 1, 0, 0],
      scroll: [10, 0, 1, -0.3],
      color: [1.4, 1.5, 1.8],
    });
    const plain = buildRecipe(hull, faction, materials, {
      race,
      sky: 'res:/dx9/scene/universe/m02_cube_lowdetail.dds',
      generic: {},
    });
    expect(plain.hologram).toBeUndefined();
  });

  it('引擎：位置来自船体，颜色来自种族；没有喷口的船不画', () => {
    expect(recipe.engines).toMatchObject({
      nozzles: [
        { transform: [1, 2, 3], shapes: [3, 0], trail: true, lamp: 0.5 },
        { transform: [4], shapes: [0, 0], trail: false, lamp: 1 },
      ],
      plume: [
        { color: [15, 8, 5], speed: 6, frequency: [1, 2, 3, 4], start: [0, 0, 0, 0] },
        { color: [0, 0, 0], speed: 0, frequency: [1, 2, 3, 4] },
      ],
      gradients: ['res:/g0.dds', 'res:/g1.dds'],
      glow: { size: 10 },
      halo: { round: 7 },
      lamp: {
        radius: [10, 15],
        color: [
          [0.6, 0.4, 0.2],
          [0.3, 0.6, 1],
        ],
        offset: 0,
        noise: [0.2, 40],
      },
      warp: {
        plume: [{ color: [9, 13, 12] }, { color: [0, 0, 0] }],
      },
      trail: [9, 6, 3],
      shapes: 'res:/shape.dds',
      shapeCount: 8,
    });
    const still = buildRecipe({ ...hull, booster: undefined }, faction, materials, {
      race,
      sky: 'res:/dx9/scene/universe/m02_cube_lowdetail.dds',
      generic,
    });
    expect(still.engines).toBeUndefined();
  });

  it('无人机：火焰一直全开，没有尾迹', () => {
    const booster = { ...hull.booster, alwaysOn: true, hasTrails: false };
    const drone = buildRecipe({ ...hull, booster }, faction, materials, {
      race,
      sky: 'res:/sky.dds',
      generic,
    });
    expect(recipe.engines!.alwaysOn).toBe(false);
    expect(drone.engines!.alwaysOn).toBe(true);
    expect(drone.engines!.nozzles.map((nozzle) => nozzle.trail)).toEqual([false, false]);
  });

  it('带上星云背景、默认徽标和击杀标记的颜色', () => {
    expect(recipe.sky).toBe('res:/dx9/scene/universe/m02_cube_lowdetail.dds');
    expect(recipe.logos).toEqual({ corporation: 'res:/corp.dds', alliance: 'res:/alliance.dds' });
    expect(recipe.decals[0]!.glow).toEqual([0.5, 0, 0]);
  });

  it('分区没写的材质用主分区的', () => {
    expect(materialNames(hull, faction)).toEqual(['a', 'b', 'c', 'd', 'glass']);
    expect(recipe.areas[0]!.materials[0]).toMatchObject({ diffuse: [0.1, 0.2, 0.3], gloss: 0.7 });
    expect(recipe.areas.map((area) => area.type)).toEqual(['Primary', 'Primary', 'Glass']);
    expect(recipe.areas.map((area) => area.heat)).toEqual([false, true, false]);
    expect(recipe.areas.map((area) => area.glow)).toEqual([
      [5, 2, 1],
      [5, 2, 1],
      [0, 0, 1],
    ]);
    expect(recipe.areas[0]!.textures).toEqual({ albedo: 'res:/a.dds' });
  });

  it('只取默认看得见的贴花，势力徽标用势力的贴图，面取最高一级', () => {
    expect(recipe.decals.map((decal) => [decal.name, decal.kind])).toEqual([
      ['kill', 'killmark'],
      ['logo', 'logo'],
      ['number', 'marking'],
      ['race stripe', 'marking'],
    ]);
    expect(recipe.decals[1]!.textures).toEqual({ albedo: 'res:/logo_a.dds' });
    expect(recipe.decals[2]!.textures).toEqual({ transparency: 'res:/t.dds' });
    expect(recipe.decals[0]!.indices).toEqual([0, 1, 2]);
  });

  it('势力没有徽标时不画徽标贴花', () => {
    const plain = { ...faction, logoSet: undefined };
    const { decals } = buildRecipe(hull, plain, materials, {
      sky: 'res:/dx9/scene/universe/m02_cube_lowdetail.dds',
      generic,
    });
    expect(decals.map((decal) => decal.kind)).not.toContain('logo');
  });

  it('势力不开放 primary 时只取它自己的一套', () => {
    const police = { ...faction, visibilityGroupSet: { visibilityGroups: [{ str: 'police' }] } };
    const { decals, lights } = buildRecipe(hull, police, materials, {
      sky: 'res:/dx9/scene/universe/m02_cube_lowdetail.dds',
      generic,
    });
    expect(decals.map((decal) => decal.name)).toEqual(['police']);
    expect(lights).toHaveLength(1);
  });

  it('航行灯补上省略的默认值', () => {
    expect(recipe.lights).toEqual([
      {
        bone: 0,
        position: [1, 2, 3],
        color: [1, 0, 0],
        blinkRate: 0,
        blinkPhase: 0,
        minScale: 1,
        maxScale: 10,
      },
      {
        bone: 0,
        position: [0, 0, 0],
        color: [1, 0, 0],
        blinkRate: 0.1,
        blinkPhase: 0,
        minScale: 1,
        maxScale: 10,
      },
    ]);
  });

  it('徽标位只取联盟和军团的', () => {
    expect(recipe.banners.map((banner) => banner.kind)).toEqual(['alliance', 'corporation']);
    expect(recipe.banners[1]!.position).toEqual([4, 5, 6]);
  });
});

describe('客户端资源清单', () => {
  it('路径不分大小写，下载路径不合格式的不收', () => {
    const index = parseResourceIndex(
      'res:/A/B.dds,ab/abcdef0123_456,md5,120,60\r\nres:/bad.dds,../../secret,md5,1,1\n\n',
    );
    expect([...index]).toEqual([
      ['res:/a/b.dds', { file: 'ab/abcdef0123_456', size: 120, packed: 60 }],
    ]);
  });
});

describe('正式构建检查', () => {
  it('认得出只在本地用的预览代码，两种斜杠都行', () => {
    expect(
      previewModules([
        'C:\\app\\src\\modules\\items\\ui\\preview\\body\\bodyApi.ts',
        '/app/src/modules/items/ui/preview/simple/SimpleModels.ts',
        '/app/src/modules/items/ui/preview/dds.ts',
        '/app/src/modules/items/ui/tabs/PreviewTab.vue?vue&type=script',
        '/app/src/modules/items/ui/tabs/UsedByTab.vue',
      ]),
    ).toHaveLength(2);
  });
});

describe('按目录分开的清单', () => {
  it('每个目录列出文件名、下载路径和大小', () => {
    const text = 'res:/A/x.dds,aa/11,md5,20,10\nres:/a/b/y.gr2,bb/22,md5,40,30';
    expect([...byFolder(parseResourceIndex(text))]).toEqual([
      ['res:/a', { 'x.dds': ['aa/11', 10] }],
      ['res:/a/b', { 'y.gr2': ['bb/22', 30] }],
    ]);
  });
});
