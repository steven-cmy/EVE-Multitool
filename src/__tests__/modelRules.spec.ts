// @vitest-environment node
/** 配方没写的字段取什么值、怎么摆、停在哪个状态。规则对照 carbonengine/trinity */
import { describe, expect, it } from 'vitest';
import { ownBone, skinnedBone } from '../../scripts/model-preview/bones.mjs';
import { createAssembler } from '../../scripts/model-preview/assemble.mjs';
import { effectPlaces, sampleCurve } from '../../scripts/model-preview/effects.mjs';
import { evaluate, randomFor } from '../../scripts/model-preview/expression.mjs';
import { glowsOf } from '../../scripts/model-preview/glows.mjs';
import { areaMaterials, buildRecipe, materialNames } from '../../scripts/model-preview/recipe.mjs';
import type { ModelRig, ParticleEmitter } from '@/modules/items/ui/preview/modelApi';
import { LIGHT_REACH, lightDepth } from '@/modules/items/ui/preview/materials';
import { ParticleField } from '@/modules/items/ui/preview/particles';
import { Rig } from '@/modules/items/ui/preview/rig';
import { effectStates } from './liveStates';

const groups = new Set(['primary']);
const faction = {
  colorSet: { Primary: [1, 0, 0, 1], Hull: [0, 1, 0, 1], White: [1, 1, 1, 1] },
};
const build = (hull: object, more: object = {}, materials = {}, scene = {}) =>
  buildRecipe(
    { geometryResFilePath: 'res:/ship.gr2', ...hull },
    { ...faction, ...more },
    materials,
    { sky: 'res:/sky.dds', generic: {}, ...scene },
  );
const glows = (hull: object, more: object = {}) =>
  glowsOf({ sof6: true, ...hull }, { ...faction, ...more }, groups, 1);

describe('跟着哪根骨骼动', () => {
  it('没写编号和写了 0 不一样', () => {
    expect([ownBone(), ownBone(-1), ownBone(0), ownBone(3)]).toEqual([undefined, undefined, 0, 3]);
    const skinned = { skinned: true };
    expect(skinnedBone(skinned, {}, 0)).toBe(0);
    expect(skinnedBone(skinned, {}, -1)).toBeUndefined();
    expect(skinnedBone(skinned, { boneIndex: 0 }, -1)).toBe(0);
    expect(skinnedBone({}, { boneIndex: 4 }, 0)).toBeUndefined();
  });

  it('航行灯和灯带看整组有没有标，徽标和贴花看自己的编号', () => {
    const line = { boneIndex: 2, scaling: [2, 0, 0], spacing: 1 };
    const recipe = build({
      sof6: true,
      spriteSets: [{ skinned: true, items: [{}, { boneIndex: 5 }] }, { items: [{ boneIndex: 5 }] }],
      spriteLineSets: [{ skinned: true, items: [line] }],
      bannerSets: [{ banners: [{ usage: 1 }, { usage: 1, boneIndex: 0 }] }],
      decalSets: [{ items: [{ indexBuffers: [{ indexBuffer: [0, 1, 2] }] }] }],
    });
    expect(recipe.lights.map(({ bone }) => bone)).toEqual([0, 5, undefined, 2, 2]);
    expect(recipe.banners.map(({ bone }) => bone)).toEqual([undefined, 0]);
    expect(recipe.decals.map(({ bone }) => bone)).toEqual([undefined]);
  });

  it('面片没写编号的不跟；附带的灯不看整组', () => {
    const items = [{}, { boneIndex: 3, lights: [{}] }];
    const skinned = glows({ planeSets: [{ skinned: true, items }] });
    expect(skinned.meshes.map(({ bone }) => bone)).toEqual([undefined, 3]);
    const loose = glows({ planeSets: [{ items }] });
    expect(loose.meshes.map(({ bone }) => bone)).toEqual([undefined, undefined]);
    expect(loose.lights.map(({ bone }) => bone)).toEqual([3]);
  });

  it('骨骼编号超出范围的停在原处', () => {
    const bone = { parent: -1, position: [1, 0, 0], rotation: [0, 0, 0, 1] };
    const inverse = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const rig = new Rig(
      { bones: [{ ...bone, inverse }], bindings: [0], clips: {} } as unknown as ModelRig,
      new Float32Array(),
    );
    expect(rig.matrix(0).elements[12]).toBe(1);
    expect(rig.matrix(9).elements[12]).toBe(0);
    expect(rig.matrix().elements[12]).toBe(0);
  });
});

describe('材质', () => {
  const areas = { Primary: { material1: 'base' }, Glass: { material1: '' } };
  const look = {
    materials: ['gone', undefined, undefined, undefined],
    patternMaterials: ['none', undefined],
  } as never;

  it('涂装写的客户端里没有，就用势力的；空字符串和 None 算没写', () => {
    const own = { areaTypes: { ...areas, Sails: { material1: 'None' } } };
    const first = (area: Record<string, unknown>, found: Record<string, Record<string, unknown>>) =>
      areaMaterials(own, area, look, found)[0];
    expect(first({}, { gone: {}, base: {} })).toBe('gone');
    expect(first({}, { base: {} })).toBe('base');
    expect(first({ areaType: 1 }, { base: {} })).toBe('base');
    expect(first({ areaType: 2 }, { base: {} })).toBe('base');
    expect(first({}, {})).toBeUndefined();
  });

  it('可能用到的都列出来加载', () => {
    const own = { areaTypes: areas, defaultPatternLayer1MaterialName: 'pattern' };
    expect(materialNames({ opaqueAreas: [{}] }, own, look)).toEqual(['gone', 'base', 'pattern']);
  });
});

describe('标志和分区的颜色', () => {
  it('势力没有这一种标志的不画', () => {
    const items = [0, 1, 2, 3, 4].map((logoType) => ({
      usage: 6,
      logoType,
      name: String(logoType),
      indexBuffers: [{ indexBuffer: [0, 1, 2] }],
    }));
    const textures = [{ name: 'DecalAlbedoMap', resFilePath: 'res:/a.dds' }];
    const logoSet = { Primary: { textures }, Marking_01: { textures } };
    const { decals } = build({ decalSets: [{ items }] }, { logoSet });
    expect(decals.map(({ name }) => name)).toEqual(['0', '3']);
  });

  it('势力有这个部位但没写颜色的用船体色，没有这个部位的用主分区的', () => {
    const area = (areaTypes: object) =>
      build({ opaqueAreas: [{ areaType: 4 }] }, { areaTypes }).areas[0]!.glow;
    expect(area({ Darkhull: {}, Primary: { colorType: 4 } })).toEqual([0, 1, 0]);
    expect(area({ Darkhull: { colorType: 0 } })).toEqual([1, 0, 0]);
    expect(area({ Primary: { colorType: 4 } })).toEqual([1, 1, 1]);
    expect(area({})).toEqual([0, 1, 0]);
  });
});

describe('光雾、探照灯和面片的默认值', () => {
  it('光雾没写的用默认值，明写 0 的是 0', () => {
    const [plain] = glows({ hazeSets: [{ items: [{}] }] }).meshes;
    expect(plain).toMatchObject({ falloff: 6, source: [0.2, 2], color: [1, 0, 0] });
    const zero = { hazeFalloff: 0, sourceSize: 0, sourceBrightness: 0 };
    const [written] = glows({ hazeSets: [{ items: [zero] }] }).meshes;
    expect(written).toMatchObject({ falloff: 0, source: [0, 0] });
    expect(glows({ hazeSets: [{ items: [{ hazeBrightness: 0 }] }] }).meshes).toEqual([]);
  });

  it('探照灯没写颜色的用船体色，附带的灯内角是一半', () => {
    const transform = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const item = { transform, coneIntensity: 1, light: {} };
    const light = (more: object) =>
      glows({ spotlightSets: [{ items: [{ ...item, ...more }] }] }).lights[0]!;
    expect(light({}).color).toEqual([0, 1, 0]);
    expect(light({ colorType: 0 }).color).toEqual([1, 0, 0]);
    expect(light({}).cone![0]).toBeCloseTo(45);
    expect(light({}).cone![1]).toBeCloseTo(22.5);
    expect(light({ light: { innerAngleMultiplier: 0 } }).cone![1]).toBe(0);
  });

  it('面片和光雾附带的灯，外圈默认是两倍大', () => {
    const lit = (light: object) => ({ items: [{ scaling: [3, 1, 1], lights: [light] }] });
    for (const name of ['planeSets', 'hazeSets']) {
      expect(glows({ [name]: [lit({})] }).lights[0]).toMatchObject({ radius: 6, innerRadius: 3 });
      expect(glows({ [name]: [lit({ outerScaleMultiplier: 0 })] }).lights[0]!.radius).toBe(0);
    }
  });

  it('面片的闪烁：没写快慢的一秒一轮，第 1 种亮一半灭一半', () => {
    const loop = (item: object) =>
      glows({ planeSets: [{ items: [{ blinkMode: 1, ...item }] }] }).meshes[0]!.loops?.color;
    const { period, values } = loop({})!;
    expect(period).toBe(1);
    const red = values.map((value) => (value as number[])[0]);
    expect([red[0], red[red.length / 2 - 1], red[red.length / 2]]).toEqual([1, 1, 0]);
    expect((loop({ blinkPhase: 0.5 })!.values[0] as number[])[0]).toBe(0);
    expect(loop({ blinkRate: 0 })).toBeUndefined();
  });
});

const light = {
  _type: 'Tr2PointLight',
  position: [0, 0, 0],
  color: [1, 1, 1, 1],
  brightness: 1,
  radius: 10,
};
const lit = (tree: object, hull: Record<string, unknown> = {}, place: object = {}) =>
  effectStates([{ tree, ...place }], hull, faction, groups).still;

describe('特效摆在哪里', () => {
  it('旧船体用 children，势力提到的那组要写明显示才显示，写了几条的看最后一条', () => {
    const children = [
      { redFilePath: 'res:/a.red', groupIndex: 1 },
      { redFilePath: 'res:/b.red', groupIndex: 2, translation: [0, 0, 5] },
      { redFilePath: 'res:/c.red' },
      { redFilePath: 'res:/d.red', groupIndex: 3 },
      { redFilePath: 'res:/e.red', groupIndex: 4 },
      { redFilePath: 'res:/f.red', groupIndex: 5 },
    ];
    const shown = [
      { groupIndex: 1, isVisible: false },
      { groupIndex: 2 },
      { groupIndex: 2, isVisible: true },
      { groupIndex: 3 },
      { groupIndex: 4, isVisible: true },
      { groupIndex: 4, isVisible: false },
      { isVisible: false },
    ];
    const childSets = [{ items: [{ redFilePath: 'res:/new.red' }] }];
    expect(effectPlaces({ children, childSets }, { children: shown }, groups)).toEqual([
      { path: 'res:/b.black', translation: [0, 0, 5] },
      { path: 'res:/c.black' },
      { path: 'res:/f.black' },
    ]);
  });

  it('根节点自己的位置换成船体配方里摆的；标了不用的除外', () => {
    const tree = { translation: [100, 0, 0], lights: [light] };
    expect(lit(tree).lights[0]!.position).toEqual([0, 0, 0]);
    expect(lit(tree, {}, { translation: [0, 7, 0] }).lights[0]!.position).toEqual([0, 7, 0]);
    const own = { ...tree, useSRT: false };
    expect(lit(own, {}, { translation: [0, 7, 0] }).lights[0]!.position).toEqual([100, 0, 0]);
  });

  it('修饰先做，按顺序往前乘，再做自己的变换', () => {
    const srt = (more: object) => ({ _type: 'EveChildModifierSRT', ...more });
    const child = {
      translation: [1, 0, 0],
      scaling: [2, 2, 2],
      transformModifiers: [srt({ translation: [10, 0, 0] }), srt({ scaling: [3, 3, 3] })],
      lights: [{ ...light, position: [1, 0, 0] }],
    };
    // 1 × 3 + 10，再 × 2 + 1
    expect(lit({ objects: [child] }).lights[0]!.position).toEqual([27, 0, 0]);
  });

  it('骨骼修饰没写编号的，照旧跟上级的', () => {
    const attach = (more: object) => [{ _type: 'EveChildModifierAttachToBone', ...more }];
    const inner = (more: object) => ({
      transformModifiers: attach({ boneIndex: 4 }),
      objects: [{ transformModifiers: attach(more), lights: [light] }],
    });
    expect(lit({ objects: [inner({})] }).lights[0]!.bone).toBe(4);
    expect(lit({ objects: [inner({ boneIndex: 0 })] }).lights[0]!.bone).toBe(0);
  });

  it('边长超过船体半径 4 倍的光斑画在船体后面；特效文件里的不按探照灯画', () => {
    const quad = (size: number) => ({
      _type: 'EveChildQuad',
      scaling: [size, size, size],
      color: [1, 1, 1],
      effect: { effectFilePath: 'res:/graphics/effect/managed/space/spaceobject/flarequad.fx' },
    });
    const { flares } = lit({ objects: [quad(30), quad(50)] }, { boundingSphere: [0, 0, 0, 10] });
    expect(flares.map(({ size, behind, sharp }) => [size[0], behind, sharp])).toEqual([
      [30, undefined, undefined],
      [50, true, undefined],
    ]);
  });

  it('智能灯可以自带灯位，没写组名的用 damage 那一组', () => {
    const set = (source: object) => ({
      objects: [
        {
          _type: 'EveChildSmartLightSet',
          distribution: { placementGenerators: [source] },
          lightGroups: [
            { _type: 'EveSmartLightPointLight', customColor: [1, 1, 1], radius: 5, brightness: 1 },
          ],
        },
      ],
    });
    const hull = { locatorSets: [{ name: 'Damage', locators: [{ position: [0, 0, 9] }] }] };
    const own = {
      _type: 'EveDistributionPlacementGeneratorLocators',
      locators: [{ position: [1, 2, 3], boneIndex: 2 }],
    };
    expect(lit(set(own), hull).lights).toMatchObject([{ position: [1, 2, 3], bone: 2 }]);
    const parent = { _type: 'EveDistributionPlacementGeneratorParentLocators' };
    const [found] = lit(set(parent), hull).lights;
    expect(found!.position).toEqual([0, 0, 9]);
    expect(found!.bone).toBeUndefined();
  });
});

describe('状态机停在哪', () => {
  const show = (name: string) => ({
    _type: 'Tr2ActionSetValue',
    path: `Owner.objects["${name}"]`,
    attribute: 'display',
    value: '1',
  });
  const set = (path: string, value: string) => ({
    _type: 'Tr2ActionSetValue',
    path,
    attribute: 'value',
    value,
  });
  const go = (name: string, condition?: string) => ({ name, condition });
  const count = (states: object[], variables: object[] = []) =>
    lit({
      objects: ['a', 'b'].map((name) => ({ name, display: false, lights: [light] })),
      controllers: [{ _type: 'Tr2Controller', variables, stateMachines: [{ states }] }],
    }).lights.length;

  it('取第一条为真的，条件是空的算真；完好的船不显示受损', () => {
    expect(
      count([
        { name: 's', transitions: [go('a')] },
        { name: 'a', actions: [show('a')] },
      ]),
    ).toBe(1);
    const states = [
      { name: 's', transitions: [go('bad', 'ArmorDamage < 0.5'), go('a', 'x > 1 && !IsWarping')] },
      { name: 'a', actions: [show('a')] },
      { name: 'bad', actions: [show('a'), show('b')] },
    ];
    expect(count(states, [{ name: 'x', defaultValue: 2 }])).toBe(1);
    expect(count(states, [{ name: 'x' }])).toBe(0);
  });

  it('动作改过的变量影响后面的条件；引号里的动画名称看得懂', () => {
    const states = [
      { name: 's', actions: [set('n', 'n + 1')], transitions: [go('a', 'n == 1')] },
      { name: 'a', transitions: [go('b', 'StateTime() > CurveSetTime("Fx cs/Loop 1")')] },
      { name: 'b', actions: [show('b')] },
    ];
    expect(count(states, [{ name: 'n' }])).toBe(1);
  });

  it('转回来的就停下，不会一直转', () => {
    const states = [
      { name: 's', transitions: [go('a')] },
      { name: 'a', actions: [show('a')], transitions: [go('s')] },
    ];
    expect(count(states)).toBe(1);
  });
});

describe('算式', () => {
  const run = (text: string, terms = {}) => evaluate(text, terms);

  it('运算符的先后', () => {
    expect(run('.5 + 1')).toBe(1.5);
    expect(run('2 + 3 * 4 % 5')).toBe(4);
    expect(run('-2 ^ 2')).toBe(-4);
    expect(run('2 ^ 3 ^ 2')).toBe(512);
    expect(run('1 + 1 == 2 && 3 > 4 || !0')).toBe(1);
    expect(run('a > 0 ? 1 : a < 0 ? 2 : 3', { a: 0 })).toBe(3);
    expect(run('1 != 1')).toBe(0);
  });

  it('函数和常量', () => {
    expect(run('clamp(5, 0, 2) + lerp(0, 10, .5)')).toBe(7);
    expect(run('sqrt(pow(3, 2)) + floor(1.9) + ceil(1.1) + sign(-3)')).toBe(5);
    expect(run('radians(180) - pi')).toBeCloseTo(0);
    expect(run('pi2 / pi')).toBeCloseTo(2);
    expect(run('noise(time) + fractal(time, 1, 2, 3)')).toBe(1);
  });

  it('看不懂的算 0', () => {
    for (const text of ['', '1 +', '(1', '1 2', 'a = 1', 'gone(1)']) expect(run(text)).toBe(0);
  });

  it('同一条曲线的随机数每次一样，在两个数之间', () => {
    const { randconst } = randomFor(7);
    expect(randconst!(2, 4)).toBe(randomFor(7).randomConstant!(2, 4));
    expect(randconst!(2, 4)).not.toBe(randomFor(8).randconst!(2, 4));
    expect(randconst!(2, 4)).toBeGreaterThanOrEqual(2);
    expect(randconst!(2, 4)).toBeLessThan(4);
  });

  it('曲线的算式能用这一刻，和接在前面的曲线在别的时刻的值', () => {
    const tree = (expression: string) => ({
      lights: [{ ...light, _id: 1 }],
      curveSets: [
        {
          _type: 'TriCurveSet',
          curves: [
            {
              _type: 'Tr2CurveScalarExpression',
              _id: 2,
              expression,
              input1: 2,
              inputs: [
                {
                  _type: 'Tr2CurveScalar',
                  keys: [
                    { time: 0, value: 0, interpolation: 1 },
                    { time: 4, value: 8 },
                  ],
                },
              ],
            },
          ],
          bindings: [
            {
              sourceObject: { _ref: 2 },
              destinationObject: { _ref: 1 },
              destinationAttribute: 'brightness',
            },
          ],
        },
      ],
    });
    // 只播一遍的停在末尾
    expect(lit(tree('input(0)')).lights[0]!.color[0]).toBe(8);
    expect(lit(tree('inputAt(0, input1)')).lights[0]!.color[0]).toBe(4);
    expect(lit(tree('time')).lights[0]!.color[0]).toBe(4);
  });

  it('曲线两端之外：来回，或沿两端的斜率延伸', () => {
    const keys = [
      { time: 0, value: 0, interpolation: 1, leftTangent: 1 },
      { time: 2, value: 10, rightTangent: 3 },
    ];
    const mirror = { keys, extrapolationBefore: 2, extrapolationAfter: 2 };
    expect([3, 4, 5, -1].map((time) => sampleCurve(mirror, time))).toEqual([5, 0, 5, 5]);
    const linear = { keys, extrapolationBefore: 3, extrapolationAfter: 3 };
    expect([4, -2, 1].map((time) => sampleCurve(linear, time))).toEqual([16, -2, 5]);
  });
});

describe('客户端里没有涂装写的势力', () => {
  it('记下来，不因为它打不开', async () => {
    const missing: string[] = [];
    const asked: string[] = [];
    const assembler = createAssembler({
      has: async () => false,
      read: async (name) => {
        asked.push(name);
        return undefined;
      },
      onMissing: (file) => missing.push(file),
    });
    const model = { turret: 'res:/gun' } as never;
    const ship = { faction: 'own' } as never;
    const chosen = { look: { faction: 'gone' } } as never;
    await expect(assembler.turret(model, ship, chosen)).rejects.toThrow('res:/gun');
    expect(missing).toEqual(['faction gone']);
    expect(asked.some((name) => name.endsWith('/factions/own.black'))).toBe(true);
    expect(asked.some((name) => name.includes('gone'))).toBe(false);
  });
});

describe('航行灯往镜头方向挪多少', () => {
  const radius = 500;
  /** 画面高 800 像素、视角 30 度时，离镜头 1 的地方 1 有多少像素 */
  const pixels = 400 / Math.tan(Math.PI / 12);

  it('拉得再远也不超过船体半径的 1%，不会透过船体', () => {
    for (const away of [1.2, 3, 8]) {
      const depth = away * radius;
      for (const size of [4, 9, 200]) {
        const shift = depth - lightDepth(depth, size, pixels, radius * LIGHT_REACH);
        expect(shift).toBeGreaterThan(0);
        expect(shift).toBeLessThanOrEqual(radius * 0.01 + 1e-9);
      }
    }
  });

  it('小灯只挪自己的半径，贴着镜头的不越过镜头', () => {
    expect(lightDepth(100, 4, 200, 50)).toBeCloseTo(99);
    expect(lightDepth(2, 1000, 200, 50)).toBeCloseTo(0.2);
  });
});

describe('烟和火花', () => {
  const emitter = (more: Partial<ParticleEmitter>): ParticleEmitter => ({
    position: [10, 0, 0],
    direction: [0, 0, 1],
    rate: 20,
    radius: 0,
    angles: [0, 0],
    speed: [0, 0],
    life: [2, 2],
    sizes: [1, 1, 1],
    variance: 0,
    colors: Array(16).fill(1),
    midpoint: 0.5,
    tile: 1,
    drag: 0,
    gravity: 0,
    turbulence: 0,
    frequency: 1,
    spin: 0,
    ...more,
  });
  const first = (more: Partial<ParticleEmitter>, random = 0.5) => {
    const field = new ParticleField(() => random);
    const source = emitter(more);
    for (let i = 0; i < 10; i++) field.step([source], i / 20, 0.05);
    return field.alive[0]!;
  };

  it('从飞出去的那一侧冒出来', () => {
    const { position } = first({ radius: 5 });
    expect(position.toArray().map(Math.round)).toEqual([10, 0, 5]);
  });

  it('重力是正数的往上', () => {
    expect(first({ gravity: 10 }).velocity.y).toBeGreaterThan(0);
    expect(first({ gravity: -10 }).velocity.y).toBeLessThan(0);
  });

  it('外角到四分之一圈的，四面八方都有', () => {
    // 取到最大的角度时飞向正后方
    const speed: [number, number] = [5, 5];
    expect(first({ speed, angles: [0, Math.PI / 2] }, 0.999).velocity.z).toBeLessThan(-4.9);
    expect(first({ speed, angles: [0, 1] }, 0.999).velocity.z).toBeGreaterThan(0);
  });
});
