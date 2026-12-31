// @vitest-environment node
/** 残骸、NPC、光点和油膜 */
import { MeshStandardMaterial, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createAssembler, filesIn } from '../../scripts/model-preview/assemble.mjs';
import { burntOf, decodeBlack } from '../../scripts/model-preview/decode.mjs';
import { buildModels } from '../../scripts/model-preview/models.mjs';
import { packIDs, positionsOf } from '../../scripts/model-preview/packed.mjs';
import { areaMaterials, buildRecipe, materialNames } from '../../scripts/model-preview/recipe.mjs';
import { wreckOf } from '../../scripts/model-preview/wrecks.mjs';
import { readShape } from '@/modules/items/ui/preview/geometry';
import { holeMaterial, hullMaterial } from '@/modules/items/ui/preview/materials';
import type { HullArea, HullDecal, ModelRig } from '@/modules/items/ui/preview/modelApi';
import { readRoutes, spotsKey } from '@/modules/items/ui/preview/traffic';
import { effectStates } from './liveStates';

// 配方文件换成 JSON，`{ "$big": "5" }` 是 BigInt
vi.mock('@carbonenginejs/runtime/blue/formats/black', () => ({
  CjsBlackFormat: {
    read: (bytes: Uint8Array) => ({
      object: JSON.parse(new TextDecoder().decode(bytes), (_key, value) =>
        typeof value?.$big === 'string' ? BigInt(value.$big) : value,
      ),
    }),
  },
}));
const black = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe('物品对应的残骸', () => {
  const types = [
    { typeID: 1, groupID: 25, published: true },
    { typeID: 2, groupID: 25, published: false },
    { typeID: 3, groupID: 99, published: false },
    { typeID: 4, groupID: 25, published: true },
    { typeID: 5, groupID: 25, published: true },
    { typeID: 6, groupID: 25, published: true },
    { typeID: 100, groupID: 186, published: false },
    { typeID: 101, groupID: 186, published: false },
    { typeID: 102, groupID: 25, published: true },
  ];
  const groups = [
    { groupID: 25, categoryID: 6 },
    { groupID: 99, categoryID: 11 },
    { groupID: 186, categoryID: 2 },
  ];
  // 101 没有模型
  const models = new Map([1, 2, 3, 4, 5, 6, 100, 102].map((id) => [id, {}]));
  const table = new Map([
    [1, 100],
    [2, 100],
    [3, 100],
    [4, 101],
    [5, 102],
  ]);

  it('没发布的只有 NPC 有；残骸要在组 186，还要有模型', () => {
    expect(wreckOf(models, types, groups, table)).toEqual({ 1: 100, 3: 100 });
  });

  it('没读到对应表时用上一份的，读到了就不看上一份', () => {
    const previous = { 1: 100, 6: 100 };
    expect(wreckOf(models, types, groups, undefined, previous)).toEqual(previous);
    expect(wreckOf(models, types, groups, table, previous)).toEqual({ 1: 100, 3: 100 });
    expect(wreckOf(models, types, groups)).toEqual({});
  });

  it('受损星门既没有残骸，也不是残骸', () => {
    const gates = [93250, 93251, 93252];
    const found = wreckOf(
      new Map([...models, ...gates.map((id): [number, object] => [id, {}])]),
      [...types, ...gates.map((typeID) => ({ typeID, groupID: 10, published: false }))],
      [...groups, { groupID: 10, categoryID: 2 }],
      new Map([...table, [93250, 100], [6, 93251]]),
    );
    expect(found).toEqual({ 1: 100, 3: 100 });
  });
});

describe('清单里的编号', () => {
  it('存成差值，读回来一样', () => {
    for (const ids of [[], [7], [3, 4, 90, 1000]]) {
      expect([...positionsOf(packIDs(ids))]).toEqual(ids.map((id, i) => [id, i]));
    }
    expect(packIDs([3, 4, 90])).toEqual([3, 1, 86]);
  });
});

describe('没发布的物品', () => {
  const graphic = (graphicID: number, faction: string, race: string) => ({
    graphicID,
    sofHullName: graphicID === 9 ? undefined : 'hull',
    sofFactionName: faction,
    sofRaceName: race,
  });
  const type = (typeID: number, groupID: number, graphicID: number, more = {}) => ({
    typeID,
    groupID,
    graphicID,
    published: false,
    name: { en: String(typeID) },
    ...more,
  });
  const models = buildModels({
    types: [
      type(1, 186, 1),
      type(2, 4081, 1),
      type(3, 99, 1, { factionID: 500010, raceID: 4 }),
      type(4, 99, 2, { raceID: 2 }),
      type(5, 99, 3, { raceID: 2 }),
      type(6, 99, 4),
      type(7, 99, 5),
      type(8, 99, 9),
    ],
    groups: [
      { groupID: 186, categoryID: 2 },
      { groupID: 4081, categoryID: 2 },
      { groupID: 99, categoryID: 11 },
    ],
    graphics: [
      graphic(1, 'amarrbase', 'amarr'),
      graphic(2, 'amarrinfested', 'amarr'),
      graphic(3, 'angelbase', 'minmatar'),
      graphic(4, 'mordubase', 'mordu'),
      graphic(5, 'nobody', 'generic'),
      graphic(9, 'amarrbase', 'amarr'),
    ],
  });

  it('残骸和失灵的星门有模型，没有船体的 NPC 不收', () => {
    expect([...models.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(models.get(1)!.npc).toBeUndefined();
  });

  it('NPC 不能跃迁；背景先看势力编号，再看势力配方，再看种族配方，不看种族编号', () => {
    const npcs = [3, 4, 5, 6, 7].map((id) => models.get(id)!);
    expect(npcs.every(({ npc, warps }) => npc && !warps)).toBe(true);
    expect(npcs.map(({ backdrop }) => backdrop)).toEqual([
      'guristas',
      'none',
      'angel',
      'morduslegion',
      'none',
    ]);
  });
});

const faction = {
  areaTypes: { Primary: { material1: 'own', colorType: 0 }, Wreck: { material1: 'sect' } },
  colorSet: { Primary: [1, 0, 0, 1], Fire: [9, 4, 1, 1] },
};
const generic = { genericWreckMaterial: { material1: 'burnt', colorType: 11 } };
const build = (hull: object) =>
  buildRecipe(
    { geometryResFilePath: 'res:\\a\\b.gr2', ...hull },
    faction,
    {},
    { sky: '', generic },
  );
/** `Wreck` 分区 */
const WRECK = 5;

describe('残骸的断面', () => {
  const area = { areaType: WRECK };

  it('先用通用的残骸材质，不给通用配方时和原来一样', () => {
    const known = { own: {}, sect: {}, burnt: {} };
    expect(areaMaterials(faction, area, undefined, known, generic)[0]).toBe('burnt');
    expect(areaMaterials(faction, {}, undefined, known, generic)[0]).toBe('own');
    expect(areaMaterials(faction, area, undefined, known)[0]).toBe('sect');
    expect(materialNames({ opaqueAreas: [area] }, faction, undefined, generic)).toEqual([
      'burnt',
      'sect',
      'own',
    ]);
    expect(build({ opaqueAreas: [area] }).areas[0]!.glow).toEqual([9, 4, 1]);
  });

  it('烧痕只看着色器；第三个数是负的断面只烧到六成', () => {
    const burnt = (areaType: number, limit: number, shader = 'quad/quadwreckv5.fx') => ({
      areaType,
      shader,
      parameters: [
        { name: 'WreckFactors', value: [4, 2, limit, 1] },
        { name: 'WreckColor', value: [0.5, 0.4, 0.3, 1] },
      ],
    });
    const { areas } = build({
      opaqueAreas: [burnt(WRECK, -1), burnt(WRECK, 1), burnt(0, -1), burnt(WRECK, -1, 'quadv5.fx')],
    });
    expect(areas.map(({ burn }) => burn?.most)).toEqual([0.6, 1, 1, undefined]);
    expect(areas[0]!.burn).toEqual({ repeat: 4, strength: 2, most: 0.6, color: [0.5, 0.4, 0.3] });
  });

  it('破洞的贴图和余烬颜色；路径的反斜杠换掉', () => {
    const textures = ['DecalHoleMap', 'DecalInsideCubeMap', 'DecalTransparencyMap'].map((name) => ({
      name,
      resFilePath: `res:/${name}.dds`,
    }));
    const hole = { usage: 2, textures, indexBuffers: [{ indexBuffer: [0, 1, 2] }] };
    const recipe = build({
      decalSets: [
        {
          items: [hole, { ...hole, parameters: [{ name: 'DecalGlowColor', value: [3, 2, 1, 1] }] }],
        },
      ],
    });
    expect(recipe.decals.map(({ kind, glow }) => [kind, glow])).toEqual([
      ['hole', [0, 0, 0]],
      ['hole', [3, 2, 1]],
    ]);
    expect(recipe.decals[0]!.textures).toEqual({
      hole: 'res:/DecalHoleMap.dds',
      insideCube: 'res:/DecalInsideCubeMap.dds',
      transparency: 'res:/DecalTransparencyMap.dds',
    });
    expect(recipe.geometry).toBe('res:/a/b.gr2');
  });

  it('只有涂装自己带的破洞有灯，颜色按涂装的颜色表取', () => {
    const hole = { usage: 2, indexBuffers: [{ indexBuffer: [0, 1, 2] }] };
    const { decals } = buildRecipe(
      {
        geometryResFilePath: 'res:/a.gr2',
        decalSets: [
          { items: [hole] },
          { visibilityGroup: 'minmatar_rust', items: [hole, { ...hole, glowColorType: 7 }] },
        ],
      },
      {
        ...faction,
        visibilityGroupSet: { visibilityGroups: [{ str: 'primary' }, { str: 'minmatar_rust' }] },
        colorSet: { Primary: [0.7, 0.3, 0.2, 1], Red: [1.6, 0.2, 0, 1] },
      },
      {},
      { sky: '', generic },
    );
    expect(decals.map(({ lamp }) => lamp)).toEqual([undefined, [0.7, 0.3, 0.2], [1.6, 0.2, 0]]);
  });

  it('岩石也有重复铺开的细节', () => {
    const parameters = [
      { name: 'Detail1Data', value: [8, 1, 0] },
      { name: 'DetailSelector', value: [1, 1, 1, 1] },
    ];
    const shaders = ['organic/rockv5.fx', 'quad/quaddetailv5.fx', 'quad/quadv5.fx'];
    const { areas } = build({ opaqueAreas: shaders.map((shader) => ({ shader, parameters })) });
    expect(areas.map(({ details }) => Boolean(details))).toEqual([true, true, false]);
  });
});

describe('每个顶点烧到多少', () => {
  const raw = (vertices: object[]) => ({
    Meshes: [undefined, { PrimaryVertexData: { Vertices: vertices } }],
  });

  it('越黑烧得越重；没有顶点颜色的全部烧到', () => {
    const points = [{ DiffuseColor0: [1, 0, 0, 1] }, { DiffuseColor0: [0.25, 1, 1, 1] }];
    expect([...burntOf(raw(points), 2)]).toEqual([0, 0.75]);
    expect([...burntOf({ fileInfo: raw([{}, {}]) }, 2)]).toEqual([1, 1]);
    expect([...burntOf({}, 2)]).toEqual([1, 1]);
  });

  it('多读一段，后面的索引和动画采样不错位', () => {
    const head = 13;
    const bones = {
      bones: [{ parent: -1, position: [0, 0, 0], rotation: [0, 0, 0, 1], name: 'root' }],
      bindings: [0],
      clips: { normal: { duration: 1, tracks: [{ bone: 0, frames: 1 }] } },
    } as unknown as ModelRig;
    const read = (burnt: boolean) => {
      const size = head + (burnt ? 1 : 0);
      const data = new ArrayBuffer((size * 3 + 3 + 10) * 4);
      new Float32Array(data, 0, size * 3).fill(0.5);
      new Uint32Array(data, size * 12, 3).set([2, 1, 0]);
      new Float32Array(data, size * 12 + 12).set([7, 8, 9, 0, 0, 0, 1, 1, 1, 1]);
      return readShape(data, {
        geometry: { vertices: 3, indices: 3, areas: [], ...(burnt && { burnt }) },
        rig: bones,
      });
    };
    for (const burnt of [true, false]) {
      const shape = read(burnt);
      expect([...shape.whole.index!.array]).toEqual([2, 1, 0]);
      expect(shape.whole.hasAttribute('burnt')).toBe(burnt);
      expect(shape.rig!.joint('root')!.elements.slice(12, 15)).toEqual([7, 8, 9]);
    }
  });
});

describe('NPC 的配方', () => {
  const FACTORY = 'res:/dx9/model/spaceobjectfactory';
  const files: Record<string, unknown> = {
    [`${FACTORY}/hulls/ship.black`]: {
      sof6: true,
      geometryResFilePath: 'res:/ship.gr2',
      decalSets: [
        {
          items: [
            {
              usage: 1,
              textures: [{ name: 'DecalAlbedoMap', resFilePath: 'res:/kill.dds' }],
              indexBuffers: [{ indexBuffer: [0, 1, 2] }],
            },
          ],
        },
      ],
      bannerSets: [{ banners: [{ usage: 0 }, { usage: 1 }] }],
    },
    [`${FACTORY}/factions/own.black`]: {},
    [`${FACTORY}/races/talocan.black`]: {},
    [`${FACTORY}/generic.black`]: {},
    'res:/dx9/scene/preview/talocan.black': {},
    'res:/dx9/scene/preview/generic.black': {
      backgroundEffect: {
        resources: [
          {
            name: 'NebulaMap',
            resourcePath: 'res:/dx9/scene/universe/m02_cube.dds',
          },
        ],
      },
    },
    'res:/dx9/scene/showinfo/showinfo_background_none_01a.black': {},
  };
  const assembler = createAssembler({
    has: async (name) => name in files || name.endsWith('.dds'),
    read: async (name) => (name in files ? black(files[name]) : undefined),
  });
  const model = {
    hull: 'ship',
    faction: 'own',
    race: 'talocan',
    backdrop: 'none',
    skins: [],
  };

  it('种族的场景没有星云时用通用的；没有击杀标记，玩家的船还有', async () => {
    const npc = await assembler.files({ ...model, npc: true } as never, {});
    expect(npc.some((file) => file.includes('m02_cube'))).toBe(true);
    expect(npc).not.toContain('res:/kill.dds');
    expect(await assembler.files(model as never, {})).toContain('res:/kill.dds');
  });

  it('后台下载用的清单和打开时的一样，带着决定贴图多大的几部分', async () => {
    const { files: names, recipe } = await assembler.needs(model as never, {});
    expect(names).toEqual(await assembler.files(model as never, {}));
    expect(Object.keys(recipe)).toEqual(['areas', 'decals', 'pattern']);
  });

  it('配方里的 BigInt 换成普通的数', () => {
    expect(decodeBlack(black({ a: [{ $big: '5' }] }))).toEqual({ a: [5] });
  });
});

describe('沿路线走的光点', () => {
  const vec = (name: string, ...value: number[]) => ({ name, value });
  const lane = (size: number) => ({
    _type: 'EveChildMesh',
    mesh: {
      _type: 'Tr2InstancedMesh',
      geometryResPath: 'res:/quad.gr2',
      instanceGeometryResPath: 'res:/spots.gr2',
      instanceMeshIndex: 2,
      additiveAreas: [
        {
          effect: {
            effectFilePath: 'res:/graphics/effect/managed/space/specialfx/traffic.fx',
            parameters: [
              vec('TextureProperties', 256, 9, 0.02, 3),
              vec('SpriteSizes', size, 1, 1, 1),
              vec('SpriteProperties', 5, 0.004, 0, 0),
              vec('GlowColor1', 1, 0, 0, 1),
              vec('GlowColor2', 0, 1, 0, 1),
            ],
            resources: [
              { name: 'PositionMap', resourcePath: 'res:/routes.dds' },
              { name: 'TexMap', resourcePath: 'res:/dot.dds' },
            ],
          },
        },
      ],
    },
  });
  const states = (size: number) =>
    effectStates([{ tree: { objects: [lane(size)] } }], {}, { colorSet: {} }, new Set(['primary']));

  it('三种样子都有，不进面片的清单', () => {
    const { docked, still, moving } = states(12);
    for (const state of [docked, still, moving]) {
      expect(state.meshes).toEqual([]);
      expect(state.traffic).toMatchObject([
        {
          routes: 'res:/routes.dds',
          spots: 'res:/spots.gr2',
          mesh: 2,
          dot: 'res:/dot.dds',
          tints: [
            [1, 0, 0],
            [0, 1, 0],
          ],
          size: 12,
          speed: 0.02,
          spread: 3,
          least: 0.004,
        },
      ]);
    }
    expect(spotsKey(still.traffic[0]!)).toBe('res:/spots.gr2#2');
    expect(filesIn(still).sort()).toEqual(['res:/dot.dds', 'res:/routes.dds', 'res:/spots.gr2']);
  });

  it('大小是 0 的不画', () => {
    expect(states(0).still.traffic).toEqual([]);
  });

  const routes = (rows: number, format = 114, width = 256) => {
    const body = new Uint8Array(128 + width * rows * 4);
    const view = new DataView(body.buffer);
    view.setUint32(0, 0x44445320, false);
    view.setUint32(12, rows, true);
    view.setUint32(16, width, true);
    view.setUint32(84, format, true);
    new Float32Array(body.buffer, 128).forEach((_, i, all) => (all[i] = i));
    return body;
  };

  it('三行变成一行，每个像素是一处的 x、y、z', () => {
    const { width, height, data } = readRoutes(routes(6));
    expect([width, height]).toEqual([256, 2]);
    expect([...data.subarray(4, 8)]).toEqual([1, 257, 513, 1]);
    expect([...data.subarray(256 * 4, 256 * 4 + 4)]).toEqual([768, 1024, 1280, 1]);
  });

  it('格式不对、行数不对、没下全的都报错', () => {
    expect(() => readRoutes(routes(3, 116))).toThrow('format 116');
    expect(() => readRoutes(routes(4))).toThrow();
    expect(() => readRoutes(routes(3, 114, 128))).toThrow();
    expect(() => readRoutes(routes(3).subarray(0, 500))).toThrow('cut short');
    expect(() => readRoutes(new Uint8Array(4))).toThrow('not a DDS');
  });
});

describe('材质', () => {
  const lamps = {} as Parameters<typeof hullMaterial>[3];
  const value = { diffuse: [1, 1, 1], fresnel: [1, 1, 1], dust: [1, 1, 1], gloss: 1 };
  const area = (more: Partial<HullArea>): HullArea =>
    ({
      index: 0,
      count: 1,
      type: 'Primary',
      heat: false,
      patterned: false,
      materials: [value, value, value, value],
      glow: [0, 0, 0],
      textures: {},
      ...more,
    }) as HullArea;
  const texture = (path?: string) => (path ? new Texture() : undefined);
  const compiled = (material: MeshStandardMaterial) => {
    const chunks = [
      'common',
      'begin_vertex',
      'map_fragment',
      'lights_physical_fragment',
      'emissivemap_fragment',
    ];
    const text = chunks.map((name) => `#include <${name}>`).join('\n');
    const shader = { uniforms: {}, vertexShader: text, fragmentShader: text };
    material.onBeforeCompile(shader as never, undefined as never);
    return shader as typeof shader & { uniforms: Record<string, { value: unknown }> };
  };

  it('有颜色带的才有油膜，高光也跟着变', () => {
    const film = hullMaterial(area({ textures: { oilFilmLookup: 'a' } }), [], texture, lamps);
    expect(film.defines).toHaveProperty('FILM');
    const { fragmentShader } = compiled(film);
    expect(fragmentShader.indexOf('specularColorBlended')).toBeGreaterThan(
      fragmentShader.indexOf('#ifdef FILM'),
    );
    expect(hullMaterial(area({}), [], texture, lamps).defines).not.toHaveProperty('FILM');
  });

  it('只有要烧痕的分区才读顶点上的数', () => {
    const burn = {
      repeat: 4,
      strength: 2,
      most: 0.6,
      color: [1, 1, 1] as [number, number, number],
    };
    const burning = hullMaterial(area({ burn }), [], texture, lamps);
    expect(burning.defines).toHaveProperty('BURN');
    expect(compiled(burning).vertexShader).toContain('attribute float burnt;');
    const plain = hullMaterial(area({}), [], texture, lamps);
    expect(plain.defines).not.toHaveProperty('BURN');
    expect(compiled(plain).vertexShader).not.toContain('burnt');
  });

  it('洞里没有立方体贴图时是黑的', () => {
    const decal = {
      kind: 'hole',
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scaling: [1, 1, 1],
      textures: { hole: 'h', insideCube: 'c' },
    } as unknown as HullDecal;
    const made = (cube: () => Texture | undefined) =>
      holeMaterial(decal, area({}), texture, cube, lamps).defines;
    expect(made(() => new Texture())).toHaveProperty('DECK');
    expect(made(() => undefined)).not.toHaveProperty('DECK');
  });

  it('没有立方体贴图的破洞也有自己的着色器；自由无人机涂装的按名字认', () => {
    const made = (name: string, lamp?: [number, number, number]) =>
      holeMaterial(
        {
          kind: 'hole',
          name,
          lamp,
          position: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scaling: [1, 1, 1],
          textures: { hole: 'h' },
        } as unknown as HullDecal,
        area({}),
        texture,
        () => undefined,
        lamps,
      ).defines;
    expect(made('Infested_Damage_01')).toHaveProperty('HOLE');
    expect(made('Infested_Damage_01')).toHaveProperty('INFESTED');
    expect(made('Infested_Hole_04')).toHaveProperty('INFESTED');
    expect(made('Damage_01')).toHaveProperty('HOLE');
    expect(made('Damage_01')).not.toHaveProperty('INFESTED');
    expect(made('Damage_01')).not.toHaveProperty('LAMP');
    expect(made('Rust_Damage_01', [1, 0, 0])).toHaveProperty('LAMP');
    expect(made('Infested_Damage_01', [1, 0, 0])).not.toHaveProperty('LAMP');
  });
});
