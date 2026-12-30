// @vitest-environment node
/** 特效实时运行：状态机、曲线组、服务器时间、引擎和击杀 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLive, type Live, pruned } from '../../scripts/model-preview/live.mjs';
import type { EffectLight } from '@/modules/items/ui/preview/modelApi';
import { liveOf } from './liveStates';

const lamp = (more = {}) => ({
  _type: 'Tr2PointLight',
  position: [0, 0, 0],
  color: [1, 1, 1, 1],
  brightness: 1,
  radius: 10,
  ...more,
});
/** 一条从 (0, 0) 直线走到 (`end`, `most`) 的曲线，管编号是 `id` 的灯的亮度 */
const dimmer = (name: string, id: number, end: number, most: number, more = {}) => ({
  _type: 'TriCurveSet',
  _id: id + 200,
  name,
  playOnLoad: false,
  curves: [
    {
      _type: 'Tr2CurveScalar',
      _id: id + 100,
      keys: [
        { time: 0, value: 0, interpolation: 1 },
        { time: end, value: most, interpolation: 1 },
      ],
    },
  ],
  bindings: [
    {
      sourceObject: { _ref: id + 100 },
      destinationObject: { _ref: id },
      destinationAttribute: 'brightness',
    },
  ],
  ...more,
});
const controller = (states: object[], variables: object[] = []) => ({
  _type: 'Tr2Controller',
  variables,
  stateMachines: [{ states }],
});
const go = (name: string, condition: string) => ({ name, condition });
const play = (curveSetName: string, rangeName: string, more = {}) => ({
  _type: 'Tr2ActionPlayCurveSet',
  curveSetName,
  rangeName,
  ...more,
});
const show = (id: number) => ({
  _type: 'Tr2ActionSetValue',
  destination: { _ref: id },
  attribute: 'display',
  value: '1',
});

const walk = (live: Live, seconds: number, each: () => void = () => {}) => {
  for (let i = 0; i < Math.round(seconds * 20); i++) {
    live.step(0.05);
    each();
  }
};
const reds = (live: Live) => live.read().lights.map(({ color }) => color[0]!);
const nameOf = (live: Live) => live.states[0]![0];

describe('一直在运行的特效', () => {
  it('亮度跟着航速走；没变的项是同一个对象，项数不变', () => {
    const tree = {
      objects: [
        { lights: [lamp({ _id: 1 })] },
        { lights: [lamp()] },
        { display: false, lights: [lamp()] },
      ],
      curveSets: [dimmer('Speed', 1, 1, 10)],
      controllers: [
        controller([
          {
            name: 'Fly',
            actions: [
              {
                _type: 'Tr2ActionAnimateCurveSet',
                curveSet: { _ref: 201 },
                value: 'ShipSpeed() / ShipMaxSpeed()',
              },
            ],
          },
        ]),
      ],
    };
    const live = liveOf([{ tree }]);
    live.fly({ speed: 0.4 });
    live.step(0);
    const before = live.read().lights;
    expect(before).toHaveLength(3);
    expect(before[0]!.color[0]).toBeCloseTo(4);
    expect(before[2]!.shown).toBe(false);
    live.fly({ speed: 0.7 });
    live.step(0.05);
    const after = live.read().lights;
    expect(after[0]!.color[0]).toBeCloseTo(7);
    expect(after).toHaveLength(3);
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after[2]).toBe(before[2]);
  });

  it('没写循环的段停在末尾，写了的从头再来', () => {
    const range = { startTime: 0, endTime: 4 };
    const tree = {
      objects: [{ lights: [lamp({ _id: 1 }), lamp({ _id: 2 })] }],
      curveSets: [
        dimmer('Once', 1, 4, 4, { ranges: [{ name: 'Go', ...range }] }),
        dimmer('Round', 2, 4, 4, { ranges: [{ name: 'Go', ...range, looped: true }] }),
      ],
      controllers: [
        controller([{ name: 'On', actions: [play('Once', 'Go'), play('Round', 'Go')] }]),
      ],
    };
    const live = liveOf([{ tree }]);
    live.step(0);
    const seen: number[][] = [];
    walk(live, 6, () => seen.push(reds(live)));
    expect(seen.every(([once]) => Math.abs(once! - 4) < 1e-6)).toBe(true);
    const round = seen.map(([, value]) => value!);
    expect(Math.max(...round)).toBeGreaterThan(3.8);
    expect(Math.min(...round)).toBeLessThan(0.2);
    expect(round.filter((value, i) => i > 0 && value < round[i - 1]!)).toHaveLength(1);
  });

  it('别的曲线组可以带着走：先对到它给的时刻，再往前', () => {
    const lead = dimmer('Lead', 1, 10, 10, { playOnLoad: true });
    const tree = {
      lights: [lamp({ _id: 1 }), lamp({ _id: 2 })],
      curveSets: [
        {
          ...lead,
          bindings: [
            ...lead.bindings,
            {
              sourceObject: { _ref: 101 },
              destinationObject: { _ref: 202 },
              destinationAttribute: 'scaledTime',
            },
          ],
        },
        dimmer('Led', 2, 100, 100, { playOnLoad: true, scale: 0 }),
      ],
    };
    const live = liveOf([{ tree }]);
    live.step(0);
    walk(live, 1);
    const [first, second] = reds(live);
    expect(second!).toBeCloseTo(first!, 0);
  });

  it('要等一轮播完的，播完才换状态', () => {
    const ranges = [{ name: 'Loop', startTime: 0, endTime: 2, looped: true }];
    const tree = {
      objects: [{ lights: [lamp({ _id: 1 })] }],
      curveSets: [dimmer('Lamp', 1, 2, 2, { ranges })],
      controllers: [
        controller([
          {
            name: 'Wait',
            actions: [play('Lamp', 'Loop', { syncToRange: true })],
            transitions: [go('Gone', 'ShipSpeed() > 0.5')],
          },
          { name: 'Gone' },
        ]),
      ],
    };
    const live = liveOf([{ tree }]);
    live.step(0);
    walk(live, 0.5);
    live.fly({ speed: 1 });
    walk(live, 1);
    expect(nameOf(live)).toBe('Wait');
    walk(live, 1);
    expect(nameOf(live)).toBe('Gone');
  });

  it('刚打开就停靠时，照文件里写的停靠过程走到停好的状态', () => {
    const tree = {
      objects: [{ _id: 5, display: false, lights: [lamp()] }],
      controllers: [
        controller([
          { name: 'Space', transitions: [go('Docking', 'isDocked')] },
          {
            name: 'Docking',
            actions: [show(5)],
            transitions: [go('Docked', 'StateTime() > 3')],
          },
          { name: 'Docked' },
        ]),
      ],
    };
    const live = liveOf([{ tree }]);
    expect(live.docks).toBe(true);
    live.fly({ docked: true });
    live.step(0);
    expect(nameOf(live)).toBe('Docked');
    expect(live.read().lights[0]!.shown).not.toBe(false);
  });
});

describe('按日期出现的', () => {
  afterEach(() => void vi.useRealTimers());

  it('日期、星期和周期都用 UTC', () => {
    const met = (condition: string) => {
      const live = liveOf([
        {
          tree: {
            controllers: [
              controller([{ name: 'No', transitions: [go('Yes', condition)] }, { name: 'Yes' }]),
            ],
          },
        },
      ]);
      live.step(0);
      return nameOf(live) === 'Yes';
    };
    const conditions = [
      'ServerMonth() == 12 && ServerDay() == 25',
      'ServerTimeGreaterThan(2026, 12, 26, -1, -1, -1)',
      'ServerDayOfWeek() == 0',
      'IsWeekend()',
      'ServerTimePhase(86400) > 43200',
    ];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 25, 6));
    expect(conditions.map(met)).toEqual([true, false, false, false, false]);
    vi.setSystemTime(Date.UTC(2026, 11, 27, 18));
    expect(conditions.map(met)).toEqual([false, true, true, true, true]);
  });
});

describe('永远看不见的部分', () => {
  it('去掉，空位留着；会被控制器或曲线改的不动', () => {
    const child = (name: string, more = {}) => ({
      name,
      display: false,
      lights: [lamp()],
      ...more,
    });
    const curves = dimmer('Lamp', 7, 1, 1);
    const tree = {
      objects: [
        child('never'),
        child('controlled', { _id: 5 }),
        child('curved', { _id: 7 }),
        { name: 'plain', objects: [child('inside')] },
      ],
      curveSets: [curves],
      controllers: [controller([{ name: 'On', actions: [show(5)] }])],
    };
    const { objects } = pruned(tree) as { objects: { name: string; objects?: unknown[] }[] };
    expect(objects.map((node) => node?.name)).toEqual([undefined, 'controlled', 'curved', 'plain']);
    expect(objects[0]).toBeNull();
    expect(objects[3]!.objects).toEqual([null]);
  });
});

describe('跟着引擎亮的灯', () => {
  it('停靠时灭，航速越快越亮', () => {
    const light: EffectLight = {
      position: [0, 0, 0],
      direction: [0, 0, 1],
      color: [1, 1, 1],
      radius: 1,
      innerRadius: 0,
      thrust: 1,
    };
    const level = (to: Parameters<Live['fly']>[0]) => {
      const live = createLive({
        sources: [],
        size: 1,
        locators: new Map(),
        faction: {},
        variables: {},
        glows: { lights: [light] },
      });
      expect(live.docks).toBe(true);
      live.fly(to);
      live.step(0);
      return reds(live)[0]!;
    };
    expect(level({ docked: true })).toBe(0);
    expect(level({ speed: 0 })).toBeCloseTo(0.3);
    expect(level({ speed: 0.5 })).toBeGreaterThan(level({ speed: 0 }));
    expect(level({ speed: 1 })).toBeGreaterThan(level({ speed: 0.5 }));
  });
});

describe('击杀', () => {
  /** 缓存的数字比击杀数小就放一次，一次 1 秒 */
  const tree = {
    controllers: [
      controller(
        [
          {
            name: 'Idle',
            transitions: [go('Fire', 'KillCountCached < KillCount() && StateTime() > 0.1')],
          },
          {
            name: 'Fire',
            actions: [
              {
                _type: 'Tr2ActionSetValue',
                path: 'KillCountCached',
                attribute: 'value',
                value: 'KillCountCached + 1',
              },
            ],
            transitions: [go('Idle', 'StateTime() > 1')],
          },
        ],
        [{ name: 'KillCountCached' }],
      ),
    ],
  };
  const open = (count: number) => {
    const live = liveOf([{ tree }]);
    live.kill(count);
    let [fired, last] = [0, 'Idle' as string | undefined];
    /** 走这么多秒，放了几次 */
    const run = (seconds: number) => {
      fired = 0;
      walk(live, seconds, () => {
        const now = nameOf(live);
        if (now === 'Fire' && last !== 'Fire') fired++;
        last = now;
      });
      return fired;
    };
    live.step(0);
    return { live, run };
  };

  it('打开时不补放；加一个放一次，一次加很多也只放一次', () => {
    const { live, run } = open(50);
    expect(live.kills).toBe(true);
    expect(run(5)).toBe(0);
    live.kill(51);
    expect(run(5)).toBe(1);
    live.kill(60);
    expect(run(10)).toBe(1);
  });

  it('连着加几次就放几次，一次一次来', () => {
    const { live, run } = open(1);
    live.kill(2);
    expect(run(0.5)).toBe(1);
    live.kill(3);
    live.kill(4);
    expect(run(0.3)).toBe(0);
    expect(run(5)).toBe(2);
  });

  it('变少不放，排着的也清掉；再变多照样放', () => {
    const { live, run } = open(5);
    live.kill(6);
    run(0.5);
    live.kill(7);
    live.kill(3);
    expect(run(5)).toBe(0);
    live.kill(4);
    expect(run(5)).toBe(1);
  });

  it('减少动态效果时直接换成新数字', () => {
    const { live, run } = open(5);
    live.kill(9, true);
    expect(nameOf(live)).toBe('Idle');
    expect(run(5)).toBe(0);
    live.kill(10);
    expect(run(5)).toBe(1);
  });
});

describe('按击杀数换样子的涂装', () => {
  /** 照 2026 冬季涂装：1 到 5 杀每杀亮一条，击杀数由曲线组写进变量；每条亮多少是抽的 */
  const vein = (n: number) => play('Veins', `Stage${n}`);
  const landed = [1, 2, 3, 4, 5].map((n) =>
    go(
      `Stage${n}`,
      n === 5 ? '_killCount>=stage5' : `(_killCount>=stage${n}) && (_killCount<stage${n + 1})`,
    ),
  );
  const tree = {
    lights: [lamp({ _id: 1, brightness: 0 }), lamp({ _id: 2, brightness: 0 })],
    curveSets: [
      {
        _type: 'TriCurveSet',
        name: 'play_start',
        curves: [],
        bindings: [
          {
            sourceObject: { _type: 'EveSpaceObjectFxAttributes', _id: 50 },
            sourceAttribute: 'killCount',
            destinationObject: { _ref: 60 },
            destinationAttribute: 'value',
          },
        ],
      },
      dimmer('Veins', 1, 5, 5, {
        ranges: [0, 1, 2, 3, 4, 5].map((n) => ({ name: `Stage${n}`, startTime: n, endTime: n })),
      }),
    ],
    controllers: [
      controller(
        [
          {
            name: 'start',
            actions: [
              {
                _type: 'Tr2ActionSetValue',
                path: '_lastKillCount',
                attribute: 'value',
                value: '_killCount',
              },
              {
                _type: 'Tr2ActionSetValue',
                destination: { _ref: 2 },
                attribute: 'brightness',
                value: '1 + Random(0, 1000)',
              },
            ],
            transitions: [go('No Kills', '_killCount<stage1'), ...landed],
          },
          {
            name: 'New',
            actions: [
              {
                _type: 'Tr2ActionSetValue',
                path: '_lastKillCount',
                attribute: 'value',
                value: '_lastKillCount+1',
              },
            ],
            transitions: [
              go('No Kills', '_lastKillCount<stage1'),
              ...[1, 2, 3, 4].map((n) => go(`Stage${n}`, `_lastKillCount==stage${n}`)),
              go('Stage5', '_lastKillCount>=stage5'),
            ],
          },
          ...[0, 1, 2, 3, 4, 5].map((n) => ({
            name: n ? `Stage${n}` : 'No Kills',
            actions: [vein(n)],
            transitions: [go('New', '_killCount>_lastKillCount && StateTime() > 3')],
          })),
        ],
        [
          { _id: 60, name: '_killCount' },
          { name: '_lastKillCount' },
          ...[1, 2, 3, 4, 5].map((n) => ({ name: `stage${n}`, defaultValue: n })),
        ],
      ),
    ],
  };
  const open = (count: number) => {
    const live = liveOf([{ tree }]);
    live.kill(count);
    live.step(0);
    return live;
  };
  const lit = (live: Live) => Math.round(reds(live)[0]!);

  it('打开时直接落在对应的档，不从 0 开始补', () => {
    expect([0, 1, 4, 5, 6, 123].map((count) => nameOf(open(count)))).toEqual([
      'No Kills',
      'Stage1',
      'Stage4',
      'Stage5',
      'Stage5',
      'Stage5',
    ]);
  });

  it('一个一个加，每加一个升一档，到顶就不变了', () => {
    const live = open(0);
    const seen = [1, 2, 3, 4, 5, 6, 7].map((count) => {
      live.kill(count);
      walk(live, 4);
      return lit(live);
    });
    expect(seen).toEqual([1, 2, 3, 4, 5, 5, 5]);
  });

  it('同一档里减少，画面一点不变；换了档才换，抽到的样子也不变', () => {
    const live = open(8);
    walk(live, 4);
    const [before, drawn] = [live.read().lights, reds(live)[1]];
    for (const count of [7, 6, 5]) {
      live.kill(count);
      walk(live, 2);
      live.read().lights.forEach((light, i) => expect(light).toBe(before[i]));
    }
    live.kill(4);
    expect(lit(live)).toBe(4);
    expect(reds(live)[1]).toBe(drawn);
    live.kill(0);
    expect(lit(live)).toBe(0);
    expect(reds(live)[1]).toBe(drawn);
  });

  it('一次多了几个，只看到最后一个', () => {
    const live = open(0);
    live.kill(4);
    expect(lit(live)).toBe(3);
    walk(live, 4);
    expect(lit(live)).toBe(4);
  });
});
