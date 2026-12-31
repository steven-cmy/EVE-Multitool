// @vitest-environment jsdom
/** 系内地图移到另一个星系：不等数据，途中一直能操作 */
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
/** 目标的恒星离画面中间多远（像素） */
const sun = () => {
  const item = map['drawn'].find(({ body: { id } }) => id === 11);
  return item && ([item.x - 400, item.y - 300] as const);
};
const wheel = () =>
  map['canvas'].dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
const fire = (type: string, x: number, y: number) =>
  map['canvas'].dispatchEvent(
    Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1 }),
  );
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

it('出发时就换成目标的，从旁边滑进来，最后和刚打开时一样', async () => {
  const swap = swapTo(2, TWO);
  const done = vi.fn();
  void map.travel(2, swap)!.then(done);
  expect(swap).toHaveBeenCalledOnce();
  /** 看得见以后每一帧在哪里 */
  const seen: (readonly [number, number])[] = [];
  await pass(1100, () => {
    const now = sun();
    if (now) seen.push(now);
  });
  // 从画面外进来，一步不跳
  expect(Math.max(Math.abs(seen[0]![0]) / 400, Math.abs(seen[0]![1]) / 300)).toBeGreaterThan(0.9);
  const steps = seen.slice(1).map(([x, y], i) => Math.hypot(x - seen[i]![0], y - seen[i]![1]));
  expect(Math.max(...steps)).toBeLessThan(45);
  const last = seen[seen.length - 1];
  expect(last!.map((value) => Math.abs(Math.round(value)))).toEqual([0, 0]);
  expect(done).toHaveBeenCalledOnce();
  expect(camera().distance).toBeCloseTo(map['openDistance'](), -6);
  expect(map['drawn'].map(({ body: { id } }) => id).sort()).toEqual([11, 12]);
  // 停下以后不再重画
  await pass(100);
  expect(frames).toHaveLength(0);
});

it('数据没到也照样过去，先只有恒星；到了再出现，不影响操作', async () => {
  void map.travel(2, swapTo(2, []));
  map.setBodies([], true);
  await pass(1100);
  expect(map['journey']).toBeUndefined();
  expect(map['here']?.id).toBe(2);
  expect(map['drawn']).toHaveLength(0);
  wheel();
  await pass(1000);
  const { distance } = camera();
  expect(distance).not.toBeCloseTo(map['openDistance'](), -6);
  map.setBodies(TWO);
  await pass(32);
  expect(map['drawn'].map(({ body: { id } }) => id).sort()).toEqual([11, 12]);
  expect(camera().distance).toBe(distance);
});

it('实体到了：没动过视角的对准整个星系', async () => {
  void map.travel(2, swapTo(2, []));
  await pass(1100);
  map.setBodies(TWO);
  map.open();
  await pass(16);
  expect(camera().distance).toBeCloseTo(map['openDistance'](), -6);
});

it('途中滚轮、拖动马上有反应', async () => {
  void map.travel(2, swapTo(2, TWO));
  await pass(100);
  const before = { ...camera() };
  wheel();
  await pass(100);
  expect(camera().distance).toBeLessThan(before.distance);
  expect(map['journey']).toBeDefined();
  fire('pointerdown', 400, 300);
  fire('pointermove', 460, 300);
  expect(camera().yaw).not.toBe(before.yaw);
  fire('pointerup', 460, 300);
  await pass(1000);
  expect(map['journey']).toBeUndefined();
  expect(camera().target).toEqual([0, 0, 0]);
});

it('中途改去别处：从现在的画面接着走', async () => {
  const done = vi.fn();
  void map.travel(2, swapTo(2, TWO))!.then(done);
  await pass(300);
  const pass1 = map['passing'](map['journey']!, performance.now()).at;
  const second = swapTo(3, TWO);
  void map.travel(3, second);
  await pass(0);
  await Promise.resolve();
  expect(done).toHaveBeenCalledOnce();
  expect(second).toHaveBeenCalledOnce();
  expect(map['journey']!.from).toEqual(pass1);
  await pass(1200);
  expect(map['here']?.id).toBe(3);
  expect(map['journey']).toBeUndefined();
});

it('2D 按星图平面的方向滑，途中换 3D 边走边转', async () => {
  map.setMode('2d');
  await pass(600);
  // S3 在 S1 的左上方
  void map.travel(3, swapTo(3, TWO));
  const { from } = map['journey']!.slide;
  expect(from[0]).toBeLessThan(0);
  expect(from[1] / from[0]).toBeCloseTo(0.5);
  await pass(200);
  map.setMode('3d');
  let flat = 1;
  await pass(1000, () => {
    expect(Math.abs((camera().flat ?? 0) - flat)).toBeLessThan(0.1);
    flat = camera().flat ?? 0;
  });
  expect(camera().flat).toBe(0);
});

it('没有真实位置的、减少动态效果的不移动，交给淡入淡出', () => {
  expect(map.travel(31000005, vi.fn())).toBeUndefined();
  still = true;
  Object.assign(map['motion']!, { matches: true });
  expect(map.travel(2, vi.fn())).toBeUndefined();
});

it('背景里的星系关掉了：指不着，换星系照样移动', async () => {
  map.setSky(stars, 1, false);
  await pass(32);
  expect(map['starUnder'](400, 300)).toBeUndefined();
  void map.travel(2, () => {
    map.setBodies(TWO);
    map.setSky(stars, 2, false);
  });
  expect(map['journey']!.slide.dot).toBe(false);
  await pass(1100);
  expect(map['here']?.id).toBe(2);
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
  void map.travel(2, swapTo(2, TWO));
  expect(map['journey']!.slide.dot).toBe(false);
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
