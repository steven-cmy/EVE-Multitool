// @vitest-environment node
/** 控制器怎么改特效树、星门的启动和光束、进出跃迁时按时间重放 */
import { describe, expect, it } from 'vitest';
import { effectsOf } from '../../scripts/model-preview/effects.mjs';
import { beamCount, beamSpark } from '@/modules/items/ui/preview/effects';

const key = (time: number, value: number) => ({ time, value, interpolation: 1 });
const light = {
  _type: 'Tr2PointLight',
  position: [0, 0, 0],
  color: [1, 1, 1, 1],
  brightness: 1,
  radius: 10,
};
const clip = (duration: number) => ({ duration, tracks: [] });
const CLIPS = { 'normal>warp': clip(4), warp: clip(1), 'warp>normal': clip(8) };
const statesOf = (tree: object, clips = {}) =>
  effectsOf([{ tree }], {}, { colorSet: {} }, new Set(['primary']), clips);

/** 一条曲线管一盏灯的亮度 */
const dimmer = (name: string, id: number, more: object, ranges?: object[]) => ({
  _type: 'TriCurveSet',
  name,
  ...(ranges && { ranges }),
  curves: [{ _type: 'Tr2CurveScalar', _id: id + 100, ...more }],
  bindings: [
    {
      sourceObject: { _ref: id + 100 },
      destinationObject: { _ref: id },
      destinationAttribute: 'brightness',
    },
  ],
});

describe('控制器改属性', () => {
  const setter = (action: object) => ({
    _type: 'Tr2Controller',
    stateMachines: [
      {
        states: [{ name: 'On', actions: [{ _type: 'Tr2ActionSetValue', value: '0', ...action }] }],
      },
    ],
  });
  const lamps = () => ({
    name: 'Lamps',
    objects: [{ name: 'One', lights: [light, { ...light, position: [0, 0, 9] }] }],
  });

  it('路径从挂着控制器的那个节点往下找，多少层都行', () => {
    const path = 'Owner.objects["Lamps"].objects["One"].lights[1]';
    const child = { objects: [lamps()], controllers: [setter({ path, attribute: 'brightness' })] };
    expect(statesOf({ objects: [child] }).still.lights).toHaveLength(1);
    // 挂在根上的，从根开始找，就找不到了
    expect(
      statesOf({ objects: [{ objects: [lamps()] }], controllers: child.controllers }).still.lights,
    ).toHaveLength(2);
  });

  it('没有路径的改它直接指着的东西', () => {
    const off = setter({ destination: { _ref: 5 }, attribute: 'display' });
    const tree = { objects: [{ ...lamps(), _id: 5 }], controllers: [off] };
    expect(statesOf(tree).still.lights).toEqual([]);
  });
});

describe('藏着的智能灯组', () => {
  it('跃迁时才显示的，两个阶段的清单对得上', () => {
    const set = {
      _type: 'EveChildSmartLightSet',
      _id: 7,
      display: 0,
      distribution: {
        placementGenerators: [
          {
            _type: 'EveDistributionPlacementGeneratorLocators',
            locators: [{ position: [1, 2, 3] }],
          },
        ],
      },
      lightGroups: [
        { _type: 'EveSmartLightPointLight', color: [1, 1, 1], radius: 5 },
        { lightGroups: [{ _type: 'EveSmartLightPointLight', radius: 5 }], display: false },
      ],
    };
    const tree = {
      objects: [set],
      controllers: [
        {
          _type: 'Tr2Controller',
          stateMachines: [
            {
              states: [
                { name: 'Normal', transitions: [{ name: 'Warp', condition: 'IsWarping' }] },
                {
                  name: 'Warp',
                  actions: [
                    {
                      _type: 'Tr2ActionSetValue',
                      destination: { _ref: 7 },
                      attribute: 'display',
                      value: '1',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const states = statesOf(tree, CLIPS);
    expect(states.still.lights).toEqual([]);
    expect(states.warp!.lights).toMatchObject([{ position: [1, 2, 3], radius: 5 }]);
  });
});

describe('船体控制器播的曲线组', () => {
  const RANGES = [
    { name: 'Inactive', startTime: 0, endTime: 0 },
    { name: 'Active_Linked', startTime: 10, endTime: 12 },
  ];
  const param = (name: string, ...value: number[]) => ({ name, value });
  const particles = {
    _type: 'EveChildParticleSystem',
    name: 'ParticleSystem_Forwards',
    translation: [0, 0, 50],
    particleEmitters: [
      {
        _type: 'Tr2DynamicEmitter',
        rate: 2,
        generators: [
          { elementType: 0, minRange: [0, 4], maxRange: [0, 6] },
          { customName: 'size', minRange: [100], maxRange: [200] },
          { _type: 'Tr2SphereShapeAttributeGenerator', position: [0, 0, 7], maxRadius: 30 },
        ],
      },
    ],
    mesh: {
      transparentAreas: [
        {
          effect: {
            effectFilePath: 'res:/fx/particles/2LayerMask.fx',
            parameters: [
              param('SpriteColor', 1, 0.5, 0, 1),
              param('Color2', 2, 0, 0, 0),
              param('VelocityStretch', 0.5, 0, 0, 0),
              param('Layer1TexCoordSpeed', 0.1, 0.2, 0, 0),
            ],
            resources: [{ name: 'TexMapLayer1', resourcePath: 'res:/one.dds' }],
          },
        },
      ],
      instanceGeometryResource: {
        forces: [
          { _type: 'EveParticleDragForce', drag: 0.5 },
          { _type: 'Tr2ParticleDirectForce', force: [0, 0, 400] },
        ],
      },
    },
  };
  const gate = (more = {}) => ({
    objects: [
      { lights: [{ ...light, _id: 1, brightness: 0 }] },
      { ...particles, ...more },
      { ...particles, name: 'Sparks' },
    ],
    curveSets: [dimmer('Structure_Gate', 1, { keys: [key(0, 0), key(10, 5)] }, RANGES)],
  });

  it('星门默认是启动的，另有没启动的样子，里面没有光束', () => {
    const states = statesOf(gate());
    expect(states.still.lights).toMatchObject([{ color: [5, 5, 5] }]);
    expect(states.still.beams).toHaveLength(1);
    expect(states.gateOff!.lights).toEqual([]);
    expect(states.gateOff!.beams).toEqual([]);
  });

  it('没有这组曲线的不是星门', () => {
    expect(statesOf({ lights: [light] })).not.toHaveProperty('gateOff');
  });

  it('光束的数字从发射器、受力和着色器参数里读，写法不同的不认', () => {
    expect(statesOf(gate()).still.beams[0]).toMatchObject({
      rate: 2,
      life: [4, 6],
      size: [100, 200],
      start: 7,
      radius: 30,
      force: 400,
      drag: 0.5,
      color: [2, 1, 0],
      stretch: 0.5,
      maps: ['res:/one.dds', null, null],
      scales: [
        [1, 1],
        [1, 1],
      ],
      speeds: [
        [0.1, 0.2],
        [0, 0],
      ],
    });
    const other = { mesh: { ...particles.mesh, instanceGeometryResource: { forces: [] } } };
    expect(statesOf(gate(other)).still.beams).toEqual([]);
  });

  it('光丝越飞越快、越拉越长，两头是暗的，到了寿命就没有了', () => {
    const [beam] = statesOf(gate()).still.beams;
    expect(beamCount(beam!)).toBe(12);
    const life = Array.from({ length: 60 }, (_, i) => beamSpark(beam!, 0, i / 10));
    const alive = life.filter((spark) => spark !== undefined);
    expect(alive.length).toBeGreaterThanOrEqual(40);
    expect(alive[0]).toMatchObject({ length: 0, level: 0, age: 0 });
    expect(alive[0]!.at[2]).toBeCloseTo(7);
    for (let i = 1; i < alive.length; i++) {
      expect(alive[i]!.at[2]).toBeGreaterThan(alive[i - 1]!.at[2]);
      expect(alive[i]!.length).toBeGreaterThan(alive[i - 1]!.length);
      // 横着的位置不变
      expect(alive[i]!.at.slice(0, 2)).toEqual(alive[0]!.at.slice(0, 2));
    }
    expect(Math.hypot(...alive[0]!.at.slice(0, 2))).toBeLessThanOrEqual(30);
    expect(alive[alive.length - 1]!.level).toBeLessThan(0.05);
    // 同一条、同一轮每次算都一样
    expect(beamSpark(beam!, 3, 2)).toEqual(beamSpark(beam!, 3, 2));
  });

  it('和船体动画同名的整组在那一段播', () => {
    const tree = {
      objects: [1, 2].map((id) => ({ lights: [{ ...light, _id: id, brightness: 0 }] })),
      curveSets: [
        { ...dimmer('NormalLoop', 1, { keys: [key(0, 3)] }), playOnLoad: false },
        { ...dimmer('Warp', 2, { keys: [key(0, 4)] }), playOnLoad: false },
      ],
    };
    const states = statesOf(tree, CLIPS);
    expect(states.still.lights).toMatchObject([{ color: [3, 3, 3] }]);
    expect(states.warp!.lights).toMatchObject([{ color: [4, 4, 4] }]);
    const active = { ...dimmer('ActiveLoop', 2, { keys: [key(0, 6)] }), playOnLoad: false };
    const started = { ...tree, curveSets: [tree.curveSets[0], active] };
    expect(statesOf(started).still.lights).toMatchObject([{ color: [6, 6, 6] }]);
  });
});

describe('柔和的光斑', () => {
  it('按着色器分开', () => {
    const quad = (file: string) => ({
      _type: 'EveChildQuad',
      color: [1, 1, 1],
      effect: { effectFilePath: `res:/fx/${file}.fx` },
    });
    const { flares } = statesOf({ objects: [quad('FlareQuadSoft'), quad('flarequad')] }).still;
    expect(flares.map(({ soft }) => soft)).toEqual([true, undefined]);
  });
});

describe('进出跃迁按时间重放', () => {
  const RANGES = [
    { name: 'Loop', startTime: 0, endTime: 1 },
    { name: 'Warp2Normal', startTime: 2, endTime: 8 },
  ];
  const play = (rangeName: string) => ({
    _type: 'Tr2ActionPlayCurveSet',
    curveSetName: 'Lamp',
    rangeName,
  });
  const go = (name: string, condition: string) => ({ name, condition });
  const source = {
    objects: [{ lights: [{ ...light, _id: 1 }] }],
    curveSets: [
      {
        ...dimmer(
          'Lamp',
          1,
          // 平时是 5；退出跃迁的前 3 秒是 0，再用 3 秒亮到 5
          { keys: [key(0, 5), key(1, 5), key(1.01, 0), key(5, 0), key(8, 5)] },
          RANGES,
        ),
        playOnLoad: false,
      },
    ],
    controllers: [
      {
        _type: 'Tr2Controller',
        stateMachines: [
          {
            states: [
              { name: 'Normal', actions: [play('Loop')], transitions: [go('Warp', 'IsWarping')] },
              { name: 'Warp', transitions: [go('Leaving', '!IsWarping')] },
              {
                name: 'Leaving',
                actions: [play('Warp2Normal')],
                transitions: [go('Normal', 'StateTime() > CurveSetTime("Lamp/Warp2Normal")')],
              },
            ],
          },
        ],
      },
    ],
  };

  it('前半段还没亮，最后一格和停着时一样', () => {
    const { still, toNormal } = statesOf(source, CLIPS);
    const { period, values } = toNormal!.lights[0]!.loops!.color!;
    expect(period).toBe(8);
    const level = (values as number[][]).map(([red]) => red);
    // 开头接着跃迁中的亮度淡下去，之后一直是 0，曲线到 3 秒才开始亮
    const at = (seconds: number) => level[Math.floor((seconds / 8) * level.length)]!;
    expect(at(2.9)).toBeCloseTo(0, 1);
    expect(at(4.5)).toBeGreaterThan(1.5);
    expect(at(4.5)).toBeLessThan(3.5);
    expect(values[values.length - 1]).toEqual(still.lights[0]!.color);
  });

  it('曲线比船体动画长时，最后一小段接到下一个状态', () => {
    const { still, toNormal } = statesOf(source, { ...CLIPS, 'warp>normal': clip(4) });
    const { values } = toNormal!.lights[0]!.loops!.color!;
    expect(values[values.length - 1]).toEqual(still.lights[0]!.color);
  });

  it('没有控制器的树不变', () => {
    const states = statesOf({ lights: [light] }, CLIPS);
    expect(states.toWarp).toEqual(states.still);
    expect(states.toNormal).toEqual(states.still);
  });
});
