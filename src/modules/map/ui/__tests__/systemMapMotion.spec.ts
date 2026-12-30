// @vitest-environment jsdom
/** 会动的模型：什么时候重画、什么时候停、画得慢时通知 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ModelQuality } from '@/modules/items';
import { PRESETS } from '../../domain/quality';
import type { SystemBody } from '../../domain/systemBodies';
import { SystemMap } from '../systemMap';

const models = vi.hoisted(() => ({
  moving: true,
  change: () => {},
  quality: undefined as unknown,
  busy: () => false,
  begin: vi.fn(),
  draw: vi.fn<(...args: unknown[]) => boolean>(() => true),
  preload: vi.fn(),
  lookOfStation: () => undefined,
  setQuality: vi.fn(),
  dispose: vi.fn(),
}));
vi.mock('@/modules/items', () => ({
  loadPreloader: async () => undefined,
  loadSimpleModels: async () => (change: () => void, quality: unknown) => {
    Object.assign(models, { change, quality });
    return models;
  },
}));

const flare = vi.hoisted(() => vi.fn());
vi.mock('../starFlare', async (original) => ({
  ...(await original<typeof import('../starFlare')>()),
  drawFlare: flare,
}));

let frames: (FrameRequestCallback | undefined)[] = [];
let still = false;
let hidden = false;
let see: (on: boolean) => void = () => {};
let map: SystemMap;
const onSlow = vi.fn();
const onBoards = vi.fn();
const frame = () => {
  const now = frames;
  frames = [];
  for (const run of now) run?.(performance.now());
};
/** 播放这么久，每帧隔 `gap` 毫秒；返回画了几次 */
const play = (ms: number, gap = 16) => {
  const before = models.begin.mock.calls.length;
  for (let t = 0; t < ms; t += gap) {
    vi.advanceTimersByTime(gap);
    frame();
  }
  return models.begin.mock.calls.length - before;
};
const gate = (id: number, x: number) =>
  ({
    id,
    kind: 'gate',
    name: `g${id}`,
    typeID: 0,
    typeName: '',
    position: [x, 0, 0],
    model: { graphicID: id, radius: 1000 },
  }) as unknown as SystemBody;

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  [frames, still, hidden] = [[], false, false];
  models.moving = true;
  vi.clearAllMocks();
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => (frames[id - 1] = undefined));
  vi.stubGlobal('matchMedia', () => ({ matches: still }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(run: (entries: { isIntersecting: boolean }[]) => void) {
        see = (isIntersecting) => run([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
    const gradient = { addColorStop() {} };
    return new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => {
        if (key in target) return target[key];
        if (key === 'measureText') return () => ({ width: 10 });
        if (key.endsWith('Gradient')) return () => gradient;
        return () => undefined;
      },
    });
  }) as never);
  const box = document.createElement('div');
  Object.defineProperties(box, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  document.body.append(box);
});
afterEach(() => {
  map?.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const open = async (bodies = [gate(1, 0)], quality: ModelQuality = PRESETS.medium) => {
  map = new SystemMap(
    document.body.firstElementChild as HTMLElement,
    {
      onPick: vi.fn(),
      onMenu: vi.fn(),
      onSlow,
      onBoards,
    },
    () => '#888888',
  );
  map.setQuality(quality, true);
  map.setBodies(bodies);
  map.focus(1, { close: true });
  for (let i = 0; i < 40; i++) {
    vi.advanceTimersByTime(16);
    frame();
    await Promise.resolve();
  }
};

it('有会动的时最多每秒 30 次；没有就停', async () => {
  await open();
  const count = play(1000);
  expect(count).toBeGreaterThan(28);
  expect(count).toBeLessThanOrEqual(32);
  models.moving = false;
  play(100);
  expect(play(1000)).toBe(0);
});

it('60 和 120 赫兹的屏幕上都有每秒 30 次', async () => {
  await open();
  for (const rate of [60, 120]) {
    play(200, 1000 / rate);
    const count = play(2000, 1000 / rate) / 2;
    expect(count).toBeGreaterThanOrEqual(28);
    expect(count).toBeLessThanOrEqual(31);
  }
});

it('恒星的光晕跟着“灯光”开关', async () => {
  const star = { ...gate(9, 0), kind: 'star', model: undefined, radius: 1 } as SystemBody;
  await open([star, gate(1, 5e8)]);
  map.reset();
  for (const [lights, times] of [
    [true, 1],
    [false, 0],
  ] as const) {
    map.setQuality({ ...PRESETS.medium, lights }, false);
    play(1000);
    flare.mockClear();
    map.requestDraw();
    frame();
    expect(flare).toHaveBeenCalledTimes(times);
  }
});

it('暂停、滚出屏幕、进后台时停，回来接着画', async () => {
  await open();
  for (const [stop, go] of [
    [() => see(false), () => see(true)],
    [
      () => (hidden = true) && document.dispatchEvent(new Event('visibilitychange')),
      () => {
        hidden = false;
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
  ]) {
    stop!();
    play(100);
    expect(play(1000)).toBe(0);
    go!();
    expect(play(500)).toBeGreaterThan(5);
  }
  map.pause();
  expect(play(1000)).toBe(0);
  map.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

it('过渡中不另外申请', async () => {
  await open();
  map.exit();
  expect(play(1000)).toBe(0);
});

it('减少动态效果时当作动画关着', async () => {
  still = true;
  await open();
  expect(models.quality).toEqual({ ...PRESETS.medium, motion: false });
});

it('只有最大的两个有灯光和动画', async () => {
  await open([gate(1, 0), gate(2, 900), gate(3, -900)]);
  models.draw.mockClear();
  map.requestDraw();
  frame();
  const alive = models.draw.mock.calls.map((call) => (call[3] as { alive: boolean }).alive);
  expect(alive.length).toBeGreaterThan(1);
  expect(alive.filter(Boolean).length).toBeLessThanOrEqual(2);
});

it('牌子的数据只在开着、够大、不是从上往下看时要一次', async () => {
  await open();
  expect(onBoards).not.toHaveBeenCalled();
  map.dispose();
  await open([gate(1, 0)], PRESETS.high);
  play(500);
  expect(onBoards).toHaveBeenCalledTimes(1);
  map.setBoards(new Map([[1, { signs: { 5: 'caldari' }, posters: true }]]));
  frame();
  expect(models.draw.mock.lastCall![3]).toMatchObject({
    id: 1,
    signs: { 5: 'caldari' },
    noPosters: false,
  });
});

it('一直画得很慢时通知一次；自己选过的不量', async () => {
  await open();
  play(5_000, 60);
  expect(onSlow).not.toHaveBeenCalled();
  play(20_000, 60);
  expect(onSlow).toHaveBeenCalledTimes(1);
  onSlow.mockClear();
  map.setQuality(PRESETS.medium, false);
  play(30_000, 60);
  expect(onSlow).not.toHaveBeenCalled();
});
