// @vitest-environment jsdom
/** 系内地图移到另一个星系：什么时候换实体，途中又有操作时怎么接 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { skyStars } from '../../domain/sky';
import type { SystemBody } from '../../domain/systemBodies';
import type { GateView } from '../gateView';
import { SystemMap } from '../systemMap';

vi.mock('@/modules/items', () => ({
  loadSimpleModels: async () => undefined,
  loadPreloader: async () => undefined,
}));

let frames: FrameRequestCallback[] = [];
let still = false;
let map: SystemMap;
const body = (id: number, kind: string, position: readonly number[]) =>
  ({ id, kind, name: `b${id}`, typeID: 0, typeName: '', position, radius: 1e8 }) as SystemBody;
const ONE = [body(1, 'star', [0, 0, 0]), body(2, 'gate', [1e12, 0, 0])];
const TWO = [body(11, 'star', [0, 0, 0]), body(12, 'gate', [0, 0, 3e12])];
const place = (id: number, x: number, y: number) =>
  ({ id, name: `S${id}`, position: [x, y, 1], flat: [x, y], regionID: 1 }) as unknown as MapSystem;
const stars = skyStars([place(1, 0, 0), place(2, 2, 0), place(3, -2, 1)], () => ({
  ...{ security: '0.5', color: '#ffff00', region: 'Domain' },
}));
/** 过这么多毫秒，一帧 16 毫秒；中间让数据到达的回调先跑 */
const pass = async (ms: number, each: () => void = () => undefined) => {
  for (let t = 0; t < ms; t += 16) {
    vi.advanceTimersByTime(16);
    const now = frames;
    frames = [];
    for (const run of now) run(performance.now());
    await Promise.resolve();
    each();
  }
};
const swapTo = (id: number, bodies: SystemBody[]) =>
  vi.fn(() => {
    map.setBodies(bodies);
    map.setSky(stars, id);
  });
const camera = () => map['camera'];
const lineTo = (far: readonly [number, number, number]): GateView => ({
  lines: [
    {
      ...{ key: 'gate:2', system: 2, gate: 2, far, name: '', security: '' },
      ...{ securityColor: '#ffffff', colors: ['#ffffff', '#ffffff'] as const },
    },
  ],
  joins: [],
  lights: [],
});
/** 连线在画面上朝哪边，角度 */
const bearing = () => {
  const { from, end } = map['traced'][0]!;
  return (Math.atan2(end[1] - from[1], end[0] - from[0]) * 180) / Math.PI;
};

beforeEach(async () => {
  [frames, still] = [[], false];
  HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  vi.stubGlobal('matchMedia', () => ({ matches: still }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      new Proxy({} as Record<string, unknown>, {
        get: (target, key: string) => {
          if (key in target) return target[key];
          if (key === 'measureText') return () => ({ width: 10 });
          if (key.endsWith('Gradient')) return () => ({ addColorStop() {} });
          return () => undefined;
        },
      }) as never,
  );
  const box = document.createElement('div');
  Object.defineProperties(box, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  map = new SystemMap(box, { onPick: vi.fn(), onMenu: vi.fn() }, () => '#888888');
  map.setBodies(ONE);
  map.setSky(stars, 1);
  map.reset();
  await pass(600);
});
afterEach(() => {
  map.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('原来的看不见了才换成目标的，最后和刚打开时一样', async () => {
  const swap = swapTo(2, TWO);
  const done = vi.fn();
  void map.travel(2, Promise.resolve(), swap)!.then(done);
  const shown: number[] = [];
  swap.mockImplementationOnce(() => {
    shown.push(map['show'].bodies);
    map.setBodies(TWO);
    map.setSky(stars, 2);
  });
  await pass(1100);
  expect(swap).toHaveBeenCalledOnce();
  expect(shown).toEqual([0]);
  expect(done).toHaveBeenCalledOnce();
  expect(camera().distance).toBeCloseTo(map['openDistance'](), -6);
  expect(map['drawn'].map(({ body: { id } }) => id).sort()).toEqual([11, 12]);
  // 停下以后不再重画
  await pass(100);
  expect(frames).toHaveLength(0);
});

it('数据慢：停在途中等，不闪空的；到了再靠近', async () => {
  let arrive = () => undefined as void;
  const swap = swapTo(2, TWO);
  void map.travel(2, new Promise<void>((done) => (arrive = done)), swap);
  await pass(3000);
  expect(swap).not.toHaveBeenCalled();
  expect(map['beacons'].get(2)).toBe(1);
  arrive();
  await pass(600);
  expect(swap).toHaveBeenCalledOnce();
  expect(map['journey']).toBeUndefined();
});

it('中途改去别处：从现在的画面接着走，原来那次不再换', async () => {
  const [first, second] = [swapTo(2, TWO), swapTo(3, TWO)];
  void map.travel(2, Promise.resolve(), first);
  await pass(300);
  const before = { ...camera() };
  void map.travel(3, Promise.resolve(), second);
  expect(camera()).toEqual(before);
  await pass(16);
  expect(Math.abs(Math.log(camera().distance / before.distance))).toBeLessThan(0.2);
  await pass(1200);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledOnce();
  expect(map['here']?.id).toBe(3);
});

it('连点两次同一个：接着走，只换一次', async () => {
  const [first, second] = [swapTo(2, TWO), swapTo(2, TWO)];
  void map.travel(2, Promise.resolve(), first);
  await pass(100);
  void map.travel(2, Promise.resolve(), second);
  await pass(1200);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledOnce();
});

it('刚到就往回走：也从现在的样子开始', async () => {
  void map.travel(2, Promise.resolve(), swapTo(2, TWO));
  await pass(700);
  const { distance } = camera();
  void map.travel(1, Promise.resolve(), swapTo(1, ONE));
  await pass(16);
  expect(Math.abs(Math.log(camera().distance / distance))).toBeLessThan(0.5);
  await pass(1200);
  expect(map['here']?.id).toBe(1);
});

it('滚轮：还在途中时不理，快到了就接手', async () => {
  const wheel = () =>
    map['canvas'].dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }));
  void map.travel(2, Promise.resolve(), swapTo(2, TWO));
  await pass(200);
  wheel();
  expect(map['journey']).toBeDefined();
  await pass(560);
  expect(map['journey']).toBeDefined();
  const { distance } = camera();
  wheel();
  expect(map['journey']).toBeUndefined();
  expect(camera().distance).toBe(distance);
});

it('途中换 2D：边走边转，到了是正交的', async () => {
  void map.travel(2, Promise.resolve(), swapTo(2, TWO));
  await pass(200);
  map.setMode('2d');
  let flat = 0;
  await pass(1000, () => {
    expect((camera().flat ?? 0) - flat).toBeLessThan(0.1);
    flat = camera().flat ?? 0;
  });
  expect(camera()).toMatchObject({ flat: 1, pitch: Math.PI / 2, yaw: 0 });
});

it('没有真实位置的、减少动态效果的不移动，交给淡入淡出', () => {
  expect(map.travel(31000005, Promise.resolve(), vi.fn())).toBeUndefined();
  still = true;
  Object.assign(map['motion']!, { matches: true });
  expect(map.travel(2, Promise.resolve(), vi.fn())).toBeUndefined();
});

it('背景里的星系关掉了：指不着，换星系照样移动，只亮两头的圆点', async () => {
  map.setSky(stars, 1, false);
  await pass(32);
  expect(map['starUnder'](400, 300)).toBeUndefined();
  const swap = vi.fn(() => {
    map.setBodies(TWO);
    map.setSky(stars, 2, false);
  });
  void map.travel(2, Promise.resolve(), swap);
  await pass(300);
  expect([...map['beacons'].keys()].sort()).toEqual([1, 2]);
  await pass(900);
  expect(swap).toHaveBeenCalledOnce();
  expect(map['here']?.id).toBe(2);
});

it('停在途中淡出：画面不再动', async () => {
  void map.travel(2, Promise.resolve(), swapTo(2, TWO));
  await pass(200);
  map.halt();
  const { distance } = camera();
  await pass(200);
  expect(camera().distance).toBe(distance);
});

it('换 2D、3D 时连线一直都在，从原来的方向转过去', async () => {
  map.setGates(lineTo([1e12, 5e15, 9e15]), false);
  await pass(32);
  let last = bearing();
  map.setMode('2d');
  map.setGates(lineTo([1e12 - 9e15, 0, 2e15]), false);
  let most = 0;
  await pass(600, () => {
    expect(map['traced']).toHaveLength(1);
    const step = Math.abs(((bearing() - last + 540) % 360) - 180);
    most = Math.max(most, step);
    last = bearing();
  });
  expect(most).toBeGreaterThan(0.5);
  expect(most).toBeLessThan(15);
  expect(map['veer']).toBeUndefined();
});

it('2D 里移动的途中也没有圆点', async () => {
  map.setMode('2d');
  await pass(600);
  const draw = vi.spyOn(map['sky'], 'draw');
  void map.travel(2, Promise.resolve(), swapTo(2, TWO));
  await pass(1100, () => expect(map['skyLevel']).toBe(0));
  expect(draw.mock.calls.every(([, , , , , alpha]) => alpha === 0)).toBe(true);
});

it('罗盘：单击转正，紧接着双击从转到一半的角度转到俯视；拖动时停在转到的地方', async () => {
  map['camera'] = { ...camera(), yaw: 2, pitch: 0.3 };
  const { distance, target } = camera();
  map.faceNorth();
  await pass(160);
  const half = camera().yaw;
  expect(half).toBeGreaterThan(0);
  map.lookDown();
  await pass(16);
  expect(Math.abs(camera().yaw - half)).toBeLessThan(0.3);
  await pass(200);
  const { pitch } = camera();
  expect(pitch).toBeLessThan(1.5);
  map['canvas'].dispatchEvent(
    Object.assign(new MouseEvent('pointerdown', { clientX: 9, clientY: 9 }), { pointerId: 1 }),
  );
  await pass(600);
  expect(camera().pitch).toBe(pitch);
  map.lookDown();
  let last = camera();
  await pass(600, () => {
    expect(Math.abs(camera().yaw - last.yaw)).toBeLessThan(0.3);
    last = camera();
  });
  expect(camera()).toMatchObject({ yaw: 0, pitch: Math.PI / 2, distance, target, flat: 0 });
});
