// @vitest-environment node
/** 按按钮才放的特效，和用得少的几种面片 */
import { describe, expect, it } from 'vitest';
import { dustOf, grainsOf, stillEmitters } from '../../scripts/model-preview/dust.mjs';
import { createLive, type LiveSource } from '../../scripts/model-preview/live.mjs';
import { curveValue } from '../../scripts/model-preview/effects.mjs';
import { sheetReader } from '../../scripts/model-preview/sheets.mjs';
import {
  CLOUD_OFF,
  CLOUD_ON,
  cloudShow,
  fireworksShow,
} from '../../scripts/model-preview/shows.mjs';
import { DustField } from '@/modules/items/ui/preview/dust';
import type { EffectDust } from '@/modules/items/ui/preview/modelApi';
import { liveOf, settled } from './liveStates';

describe('放哪些', () => {
  it('五种烟花随机一种，城里的那种有一半机会一起放', () => {
    const names = (...draws: number[]) =>
      fireworksShow(() => draws.shift()!).map(({ path }) =>
        path.match(/_(\w+)\.black/)![1]!.slice(-3),
      );
    expect(names(0, 0.9)).toEqual(['01a']);
    expect(names(0.999, 0.9)).toEqual(['01e']);
    expect(names(0.5, 0.1)).toEqual(['01c', '02a']);
    expect(fireworksShow(() => 0).map(({ lasts }) => lasts)).toEqual([20, 30]);
  });

  it('光明之子一直放到收起', () => {
    expect(cloudShow()).toHaveLength(1);
    expect(cloudShow()[0]!.lasts).toBe(Infinity);
  });
});

/** 照 col_cloud_01a 的控制器简化：出现 2 秒，收起 3 秒 */
const cloud = (more: Partial<LiveSource> = {}): LiveSource => {
  const quad = { _type: 'EveChildQuad', _id: 1, color: [1, 1, 1, 1] };
  const state = (name: string, range: string, transitions: object[]) => ({
    name,
    actions: [{ _type: 'Tr2ActionPlayCurveSet', curveSetName: 'DisplayMe_CS', rangeName: range }],
    transitions,
  });
  const to = (name: string, condition: string) => ({ name, condition });
  const played = (range: string) => `StateTime() > CurveSetTime("DisplayMe_CS/${range}")`;
  return {
    path: 'cloud.black',
    tree: {
      _type: 'EveChildContainer',
      objects: [quad],
      curveSets: [
        {
          _type: 'TriCurveSet',
          name: 'DisplayMe_CS',
          playOnLoad: false,
          ranges: [
            { name: 'off', startTime: 0, endTime: 0 },
            { name: 'off_2_on', startTime: 0, endTime: 2 },
            { name: 'on', startTime: 2, endTime: 3, looped: true },
            { name: 'on_2_off', startTime: 3, endTime: 6 },
          ],
          curves: [
            {
              _type: 'Tr2CurveScalar',
              _id: 9,
              keys: [0, 1, 1, 0].map((value, i) => ({
                time: [0, 2, 3, 6][i],
                value,
                interpolation: 1,
              })),
            },
          ],
          bindings: [
            {
              _type: 'TriValueBinding',
              sourceObject: { _ref: 9 },
              sourceAttribute: 'currentValue',
              destinationObject: { _ref: 1 },
              destinationAttribute: 'brightness',
            },
          ],
        },
      ],
      controllers: [
        {
          _type: 'Tr2Controller',
          variables: [{ name: 'DisplayMe' }, { name: 'DoTransition' }],
          stateMachines: [
            {
              name: 'main',
              startState: { _ref: 21 },
              states: [
                { _id: 21, ...state('off', 'off', [to('off_2_on', 'DisplayMe == 1')]) },
                { _id: 22, ...state('off_2_on', 'off_2_on', [to('on', played('off_2_on'))]) },
                { _id: 23, ...state('on', 'on', [to('on_2_off', 'DisplayMe == 0')]) },
                { _id: 24, ...state('on_2_off', 'on_2_off', [to('off', played('on_2_off'))]) },
              ],
            },
          ],
        },
      ],
    },
    ...more,
  } as unknown as LiveSource;
};
const play = (source: LiveSource) =>
  createLive({
    sources: [source],
    size: 0,
    locators: new Map(),
    faction: {},
    variables: {},
    glows: {},
    fresh: true,
  });
const walk = (live: ReturnType<typeof play>, seconds: number) => {
  for (let i = 0; i < seconds * 20; i++) live.step(0.05);
};

describe('按了才放', () => {
  it('从头放起，不先走到稳定的样子；改变量就出现、收起，收起后能再放', () => {
    const live = play(cloud());
    live.vary(CLOUD_ON);
    live.step(0);
    walk(live, 1);
    expect(live.states[0]).toEqual(['off_2_on']);
    walk(live, 2);
    expect(live.states[0]).toEqual(['on']);
    live.vary(CLOUD_OFF);
    walk(live, 1);
    expect(live.states[0]).toEqual(['on_2_off']);
    walk(live, 4);
    expect(live.states[0]).toEqual(['off']);
    live.vary(CLOUD_ON);
    walk(live, 1);
    expect(live.states[0]).toEqual(['off_2_on']);
  });

  it('放够时间的整份收起来', () => {
    const live = play(cloud({ lasts: 1 }));
    live.vary(CLOUD_ON);
    live.step(0);
    walk(live, 0.5);
    expect(live.read().flares[0]!.shown).not.toBe(false);
    walk(live, 1);
    expect(live.read().flares[0]!.shown).toBe(false);
  });
});

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

describe('粒子', () => {
  const system = {
    _type: 'Tr2ParticleSystem',
    maxParticleCount: 25,
    applyAging: false,
    elements: [
      { elementType: 1 },
      { customName: 'size' },
      { customName: 'rotation', usageIndex: 1 },
      { customName: 'color', usageIndex: 2 },
    ],
  };
  const still = {
    _type: 'Tr2StaticEmitter',
    geometryResourcePath: 'res:/cloud.gr2',
    particleSystem: system,
  };
  const area = (shader: string, constParameters: object[]) => ({
    effect: {
      effectFilePath: `res:/${shader}.fx`,
      constParameters,
      resources: [
        { name: 'TexMapLayer1', resourcePath: 'res:/blob.dds' },
        { name: 'TexMapLayer2', resourcePath: 'res:/lines.dds' },
      ],
    },
  });

  it('摆好的一颗颗照模型里的位置、大小、转角和颜色，一直在', () => {
    expect(stillEmitters({ objects: [{ particleEmitters: [still] }] })).toEqual([still]);
    const grains = grainsOf(still, [
      { position: [1, 2, 3], extra: [[40], [-90], [0.1, 0.2, 0.3, 0.5], []] },
    ]);
    expect(grains).toEqual([{ at: [1, 2, 3], size: 40, spin: -90, color: [0.1, 0.2, 0.3, 0.5] }]);
    const dust = dustOf(
      {
        mesh: {
          instanceGeometryResource: system,
          transparentAreas: [
            area('2layermodulatev2', [{ name: 'modulate', value: [1.5, 1, 1, 1] }]),
          ],
        },
        particleEmitters: [{ ...still, grains }],
      },
      IDENTITY,
      () => ({}) as never,
    ) as EffectDust;
    expect(dust.looks[0]).toMatchObject({
      ready: true,
      maps: ['res:/blob.dds', 'res:/lines.dds', null],
    });
    expect(dust.looks[0]!.colors![0]).toEqual([1.5, 1.5, 1.5, 0]);
    const field = new DustField([dust]);
    field.step([dust], 1);
    field.step([dust], 100);
    expect(field.grains[0]).toHaveLength(1);
    expect(field.grains[0]![0]).toMatchObject({ at: [1, 2, 3], size: [40, 40] });
  });

  it('自己不画、只往外喷火花的没有模型，也要算', () => {
    const head = {
      ...system,
      applyAging: true,
      emitParticleDuringLifeEmitter: { _type: 'Tr2GpuUniqueEmitter', rate: 6 },
    };
    const dust = dustOf(
      { particleSystems: [head], particleEmitters: [] },
      IDENTITY,
      () => ({ rate: 6 }) as never,
    );
    expect(dust).toMatchObject({ most: 25, looks: [], along: { rate: 6 } });
  });
});

describe('用得少的几种面片', () => {
  const read = (values: object, maps: object = {}) => sheetReader(values, maps);

  it('亮度写成一个数或者四个数的第一个', () => {
    const flare = (Brightness: unknown) => read({ DiffuseColor: [1, 2, 3, 1], Brightness }).flare();
    expect(flare(0.5).color).toEqual([0.5, 1, 1.5]);
    expect(flare([0.5, 0, 0, 0]).color).toEqual([0.5, 1, 1.5]);
    expect(flare(undefined).color).toEqual([1, 2, 3]);
  });

  it('边缘明暗的第三个数是打底，缩放和偏移换成一样的顺序', () => {
    const sheet = read(
      { FresnelFactors: [2, 1, 0.3, 0], Layer1Transform: [4, 5, 0.1, 0.2] },
      { Layer1Map: 'a', LayerMaskMap: 'm' },
    ).fxv5();
    expect(sheet).toMatchObject({ kind: 'layers', fresnel: [2, 1], floor: 0.3 });
    expect(sheet.transforms[0]).toEqual([0.1, 0.2, 4, 5]);
    expect(sheet.maps).toEqual(['a', null, 'm', null]);
  });

  it('没有贴图的光斑有里外两个颜色', () => {
    const spot = read({ ColorInner: [1, 1, 1, 1], ColorOutter: [0, 0, 1, 1] }).twocolorflare();
    expect(spot).toMatchObject({ round: true, maps: [null], outer: [0, 0, 1] });
  });
});

it('颜色曲线标了 srgbOutput 的要换算，没写透明度的是 1', () => {
  const keys = (value: number) => ({ _type: 'Tr2CurveScalar', keys: [{ time: 0, value }] });
  const curve = { _type: 'Tr2CurveColor', r: keys(1), g: keys(5.7366), b: keys(0) };
  expect(curveValue(curve, 0, {})).toEqual([1, 5.7366, 0, 1]);
  const [r, g] = curveValue({ ...curve, srgbOutput: true }, 0, {}) as number[];
  expect([r, g!.toFixed(2)]).toEqual([1, '2.21']);
});

it('这些面片接在特效树里', () => {
  const tree = {
    _type: 'EveChildMesh',
    mesh: {
      geometryResPath: 'res:/a.gr2',
      additiveAreas: [
        {
          effect: {
            effectFilePath: 'res:/flare.fx',
            constParameters: [{ name: 'DiffuseColor', value: [1, 1, 1, 1] }],
            resources: [{ name: 'GradientMap', resourcePath: 'res:/g.dds' }],
          },
        },
      ],
    },
  };
  const { meshes } = settled({}, [{ path: 'a.black', tree }]);
  expect(meshes).toHaveLength(1);
  expect(meshes[0]).toMatchObject({ kind: 'flat', blend: 'add', maps: ['res:/g.dds'] });
  expect(liveOf([{ path: 'a.black', tree }]).read().meshes).toHaveLength(1);
});
