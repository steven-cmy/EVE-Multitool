// @vitest-environment node
/** 老式粒子、连续触发的部件、整船的冰霜和只照亮船体的光雾 */
import { describe, expect, it } from 'vitest';
import { dustOf } from '../../scripts/model-preview/dust.mjs';
import type { Live } from '../../scripts/model-preview/live.mjs';
import { overlaysOf } from '../../scripts/model-preview/overlay.mjs';
import { DustField, forceOn, type Grain, tintAt } from '@/modules/items/ui/preview/dust';
import type { EffectDust, ParticleEmitter } from '@/modules/items/ui/preview/modelApi';
import { liveOf } from './liveStates';

const uniform = (more: object, min: number[], max = min) => ({
  _type: 'Tr2RandomUniformAttributeGenerator',
  minRange: min,
  maxRange: max,
  ...more,
});
const LIFE = uniform({ elementType: 0 }, [0, 2, 0, 0]);
const SIZE = uniform({ customName: 'sizeDynamic' }, [3, 1, 0, 0]);
const BALL = { _type: 'Tr2SphereShapeAttributeGenerator', minSpeed: 10, maxSpeed: 10 };
const SHADER = 'res:/graphics/effect/managed/space/particles/1layerdynv2.fx';

const system = (more = {}) => ({
  _type: 'Tr2ParticleSystem',
  maxParticleCount: 50,
  elements: [
    { elementType: 0 },
    { elementType: 1 },
    { elementType: 2 },
    { customName: 'sizeDynamic' },
  ],
  forces: [] as object[],
  ...more,
});
const emitter = (into: object, more = {}) => ({
  _type: 'Tr2DynamicEmitter',
  particleSystem: into,
  rate: 10,
  generators: [LIFE, SIZE, BALL],
  ...more,
});
const vector = (name: string, value: number[]) => ({ name, value });
const node = (into: object, emitters: object[], constParameters: object[] = []) => ({
  _type: 'EveChildParticleSystem',
  mesh: {
    instanceGeometryResource: into,
    geometryResPath: 'res:/graphics/generic/unit_plane.gr2',
    transparentAreas: [
      {
        effect: {
          effectFilePath: SHADER,
          constParameters,
          resources: [{ name: 'TexMapLayer1', resourcePath: 'res:/smoke.dds' }],
        },
      },
    ],
  },
  particleEmitters: emitters,
});
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const none = () => ({}) as ParticleEmitter;
const readNode = (one: object) =>
  dustOf(one as Record<string, unknown>, IDENTITY, none) as EffectDust;
const run = (field: DustField, dust: EffectDust[], seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 20); i++) field.step(dust, 0.05);
};

describe('读老式粒子', () => {
  it('发射、寿命、大小和贴图；边长 1 的方片不用下载', () => {
    const into = system({ forces: [{ _type: 'Tr2ParticleDragForce', drag: 0.4 }] });
    const dust = readNode(node(into, [emitter(into)]));
    expect(dust).toMatchObject({
      geometry: null,
      most: 50,
      ages: true,
      forces: [{ kind: 'drag', by: 0.4 }],
      emitters: [{ into: dust.number, rate: 10, ranges: { life: [LIFE.minRange, LIFE.maxRange] } }],
      looks: [{ kind: 'sprite', blend: 'over', maps: ['res:/smoke.dds', null, null] }],
    });
  });

  it('没写最多几颗的一颗都没有；少一个量没有来源的不发射', () => {
    const none = system({ maxParticleCount: undefined });
    expect(readNode(node(none, [emitter(none)]))).toBeUndefined();
    const into = system();
    const dust = readNode(node(into, [emitter(into, { generators: [LIFE, BALL] })]));
    expect(dust.emitters).toEqual([]);
  });

  it('颜色从头到尾没有透明度的只加亮；对比没写的按一半算', () => {
    const into = system();
    const look = (parameters: object[]) =>
      readNode(node(into, [emitter(into)], parameters)).looks[0];
    const clear = ['Color1', 'Color2', 'Color3'].map((name) => vector(name, [1, 1, 1, 0]));
    expect(look(clear)).toMatchObject({ ready: true, sharp: 0.5 });
    expect(look([])).toMatchObject({ ready: false });
    expect(look([vector('SpriteFactors', [0, 0, 2, 4])])).toMatchObject({ sharp: 2, grid: 4 });
  });
});

describe('老式粒子的运动', () => {
  const one = (more = {}, from = {}) => {
    const into = system(more);
    return readNode(node(into, [emitter(into, from)]));
  };

  it('按每秒的数量发射，活够了就消失，不超过上限', () => {
    const dust = one();
    const field = new DustField([dust]);
    run(field, [dust], 1);
    expect(field.grains[0]).toHaveLength(10);
    run(field, [dust], 5);
    expect(field.grains[0]!.length).toBeGreaterThan(17);
    expect(field.grains[0]!.length).toBeLessThan(23);
    const few = one({ maxParticleCount: 3 });
    const small = new DustField([few]);
    run(small, [few], 1.5);
    expect(small.grains[0]).toHaveLength(3);
  });

  it('藏起来的清空；重新触发以后从头开始', () => {
    const dust = one();
    const field = new DustField([dust]);
    run(field, [dust], 1);
    run(field, [{ ...dust, shown: false }], 0.1);
    expect(field.grains[0]).toEqual([]);
    run(field, [dust], 1);
    run(field, [{ ...dust, round: 1, emitters: [] }], 0.1);
    expect(field.grains[0]).toEqual([]);
  });

  it('消失时、飞行途中往别的地方带出东西', () => {
    const target = system();
    const into = system({ emitParticleOnDeathEmitter: emitter(target, { rate: 3 }) });
    const dust = [readNode(node(into, [emitter(into)])), readNode(node(target, []))];
    const field = new DustField(dust);
    run(field, dust, 1.9);
    expect(field.grains[1]).toEqual([]);
    run(field, dust, 0.3);
    expect(field.grains[1]!.length % 3).toBe(0);
    expect(field.grains[1]!.length).toBeGreaterThan(0);

    const sprayed: number[] = [];
    const spray = { ...none(), rate: 0, carry: 1, density: 0.5, densest: 100 };
    const flying = { ...one(), along: spray } as EffectDust;
    const smoke = new DustField([flying], (_, __, ___, count) => void sprayed.push(count));
    run(smoke, [flying], 1);
    // 每米半颗，每颗每秒走 10 米
    const total = sprayed.reduce((sum, count) => sum + count, 0);
    expect(total).toBeGreaterThan(15);
    expect(total).toBeLessThan(30);
  });

  it('各种力的方向', () => {
    const grain = { at: [2, 0, 0], velocity: [0, 4, 0], mass: 1 } as unknown as Grain;
    const push = (force: Parameters<typeof forceOn>[0]) =>
      forceOn(force, grain, 0, 0.1).map((v) => Number(v.toFixed(3)) + 0);
    expect(push({ kind: 'drag', by: 0.5 })).toEqual([0, -2, 0]);
    expect(push({ kind: 'direct', by: [0, 0, 7] })).toEqual([0, 0, 7]);
    // 再大也只到正好停下来
    expect(push({ kind: 'fluid', by: 100 })).toEqual([0, -40, 0]);
    expect(push({ kind: 'attractor', by: 3, at: [0, 0, 0] })).toEqual([3, 0, 0]);
    expect(push({ kind: 'spring', by: 3, at: [0, 0, 0] })).toEqual([-6, 0, 0]);
    expect(push({ kind: 'vortex', by: 3, at: [0, 0, 0], axis: [0, 1, 0] })).toEqual([0, 0, 3]);
  });

  it('三个颜色两段直线，中间那个在 `middle`', () => {
    const colors = [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
    ] as [number, number, number, number][];
    expect(tintAt(colors, 0.2, 0.1)[0]).toBeCloseTo(0.5);
    expect(tintAt(colors, 0.2, 0.2)[0]).toBeCloseTo(1);
    expect(tintAt(colors, 0.2, 0.6)[0]).toBeCloseTo(0.5);
  });
});

describe('连续触发的部件', () => {
  const lamp = { _type: 'Tr2PointLight', color: [1, 1, 1, 1], brightness: 1, radius: 1 };
  const places = [1, 2, 3].map((x) => ({ position: [x, 0, 0] }));
  const tree = (more: object) => ({
    objects: [
      {
        _type: 'EveChildEffectPropagator',
        _id: 1,
        localLocators: { locators: places },
        effect: { source: { _type: 'EveChildContainer', lights: [lamp] } },
        ...more,
      },
    ],
    controllers: [
      {
        _type: 'Tr2Controller',
        variables: [],
        stateMachines: [
          {
            states: [
              { name: 'Wait', transitions: [{ name: 'Fire', condition: 'IsWarping' }] },
              {
                name: 'Fire',
                actions: [
                  {
                    _type: 'Tr2ActionSetValue',
                    destination: { _ref: 1 },
                    attribute: 'trigger',
                    value: '1',
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  const lit = (live: Live) =>
    live
      .read()
      .lights.filter(({ shown }) => shown !== false)
      .map(({ position }) => position[0]);
  const walk = (live: Live, seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 20); i++) live.step(0.05);
  };
  const open = (more: object) => {
    const live = liveOf([{ tree: tree(more) }], { boundingSphere: [0, 0, 0, 10] });
    live.step(0);
    expect(live.read().lights.length).toBeGreaterThan(0);
    expect(lit(live)).toEqual([]);
    live.fly({ warping: true });
    return live;
  };

  it('一次全放', () => {
    const live = open({ triggerMethood: 2 });
    walk(live, 0.1);
    expect(lit(live)).toEqual([1, 2, 3]);
  });

  it('按半径由近到远放，放完收起来', () => {
    const key = (time: number, value: number) => ({ time, value, interpolation: 1 });
    const live = open({
      triggerSphereRadiusCurve: { _type: 'Tr2CurveScalar', keys: [key(0, 0), key(1, 1)] },
    });
    const count = live.read().lights.length;
    walk(live, 0.25);
    expect(lit(live)).toEqual([1]);
    walk(live, 0.35);
    expect(lit(live)).toEqual([1, 2, 3]);
    walk(live, 0.6);
    expect(lit(live)).toEqual([]);
    expect(live.read().lights).toHaveLength(count);
  });

  it('隔一会儿放一份，每份到时间就收，放够次数停下', () => {
    const live = open({
      triggerMethood: 1,
      frequency: 2,
      durationPerEffect: 0.9,
      stopAfterNumTriggers: 3,
    });
    walk(live, 0.2);
    expect(lit(live)).toHaveLength(1);
    walk(live, 0.5);
    expect(lit(live)).toHaveLength(2);
    walk(live, 3);
    expect(lit(live)).toEqual([]);
  });
});

describe('整船的一层', () => {
  const overlay = {
    additiveEffects: [
      {
        effectFilePath: 'res:/graphics/effect/managed/space/fx/fx3dv5.fx',
        constParameters: [vector('BaseColor', [0.1, 0.2, 0.3, 1])],
        resources: [{ name: 'LayerAllMap', resourcePath: 'res:/ice.dds' }],
      },
    ],
  };
  const controller = (states: object[]) => ({
    controllers: [{ _type: 'Tr2Controller', variables: [], stateMachines: [{ states }] }],
  });
  const wears = { _type: 'Tr2ActionOverlay', path: 'res:/ice_overlay.red' };
  const files: Record<string, object> = {
    'res:/winter': controller([{ name: 'On', actions: [wears] }]),
    'res:/denied': controller([
      { name: 'Off', transitions: [{ name: 'On', condition: 'IsWarping' }] },
      { name: 'On', actions: [wears] },
    ]),
    'res:/ice_overlay': overlay,
  };
  const read = (controllers: object[], groups: string[]) =>
    overlaysOf(
      { controllers, shapeEllipsoidRadius: [1, 2, 3] },
      new Set(groups),
      async (path) => files[path]!,
    );

  it('势力打开了分组、控制器停下来还盖着的才有', async () => {
    const winter = { path: 'res:/winter.red', visibilityGroup: 'winter' };
    expect(await read([winter], ['primary', 'winter'])).toMatchObject([
      { color: [0.1, 0.2, 0.3], reach: [1, 2, 3], textures: { volume: 'res:/ice.dds' } },
    ]);
    expect(await read([winter], ['primary'])).toEqual([]);
    expect(await read([{ path: 'res:/winter.red' }], ['primary'])).toEqual([]);
    expect(await read([{ ...winter, path: 'res:/denied.red' }], ['winter'])).toEqual([]);
  });
});

describe('别的部件', () => {
  const only = (part: object) => {
    const live = liveOf([{ tree: { objects: [part] } }]);
    live.step(0);
    return live.read();
  };

  it('只照亮船体的光雾：四个数依次是收多少、亮度、中间光源的大小和亮度', () => {
    const { meshes } = only({
      _type: 'EveChildMesh',
      scaling: [2, 4, 6],
      mesh: {
        geometryResPath: 'res:/graphics/generic/unit_cube.gr2',
        additiveAreas: [
          {
            effect: {
              effectFilePath: 'res:/environment/childhazespherical.fx',
              constParameters: [
                vector('HazeColor', [0.4, 0.8, 1, 1]),
                vector('HazeData', [9, 0.5, 1.1, 3]),
              ],
            },
          },
        ],
      },
    });
    expect(meshes).toMatchObject([
      { kind: 'haze', geometry: null, falloff: 9, source: [1.1, 3], onHull: true },
    ]);
    expect(meshes[0]).toMatchObject({ color: [0.2, 0.4, 0.5] });
  });

  it('星门上要别的粒子带着才发的，自己不发', () => {
    const smoke = (more = {}) => ({ _type: 'Tr2GpuUniqueEmitter', rate: 5, ...more });
    const { emitters } = only({
      _type: 'EveChildParticleSystem',
      particleEmitters: [smoke(), smoke({ continuousEmitter: false }), smoke({ enabled: false })],
    });
    expect(emitters).toHaveLength(1);
  });
});
