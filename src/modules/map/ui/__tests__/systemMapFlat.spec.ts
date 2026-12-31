// @vitest-environment jsdom
/** 2D 的系内地图：正交，从正上方看 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SystemBody } from '../../domain/systemBodies';
import { SystemMap } from '../systemMap';

vi.mock('@/modules/items', () => ({
  loadSimpleModels: async () => undefined,
  loadPreloader: async () => undefined,
}));

let frames: FrameRequestCallback[] = [];
let still = true;
let map: SystemMap;
const body = (id: number, kind: string, position: readonly number[], radius?: number) =>
  ({ id, kind, name: `b${id}`, typeID: 0, typeName: '', position, radius }) as SystemBody;
const frame = () => {
  const now = frames;
  frames = [];
  for (const run of now) run(performance.now());
};
const at = (id: number) => map['drawn'].find(({ members }) => members.some((b) => b.id === id));

beforeEach(() => {
  [frames, still] = [[], true];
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
});
afterEach(() => {
  map.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('同一处上下两个实体画在同一处，高的在上面', () => {
  map.setMode('2d');
  map.setBodies([
    body(1, 'star', [0, 0, 0], 1e8),
    body(2, 'gate', [1e12, 9e11, 5e11]),
    body(3, 'gate', [1e12, -9e11, 5e11]),
  ]);
  map.reset();
  frame();
  expect(at(2)).toBe(at(3));
  expect(at(2)!.members[0]!.id).toBe(2);
});

it('换 2D、3D 的途中，画面中间的比例不变', () => {
  still = false;
  map.dispose();
  const box = document.createElement('div');
  Object.defineProperties(box, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  map = new SystemMap(box, { onPick: vi.fn(), onMenu: vi.fn() }, () => '#888888');
  map.setBodies([body(1, 'star', [0, 0, 0], 3e10), body(2, 'gate', [1e12, 0, 0])]);
  frame();
  const { size } = at(1)!;
  map.setMode('2d');
  for (let i = 0; i < 40; i++) {
    vi.advanceTimersByTime(16);
    frame();
    expect(at(1)!.size).toBeCloseTo(size);
  }
  expect(map['camera'].flat).toBe(1);
});

it('放大到行星上面的实体，行星在它下面；对准行星底下的，揭开行星', () => {
  map.setMode('2d');
  const bodies = [
    body(1, 'star', [0, 0, 0], 1e8),
    body(2, 'planet', [1e12, 0, 0], 1e7),
    body(3, 'station', [1e12, 2e7, 0]),
    body(4, 'station', [1e12, -2e7, 0]),
  ];
  map.setBodies(bodies);
  frame();
  map.focus(3);
  map['camera'] = { ...map['camera'], distance: 1.2e7 };
  map.requestDraw();
  frame();
  expect(at(2)).toBeDefined();
  map.focus(4);
  map['camera'] = { ...map['camera'], distance: 1.2e7 };
  map.requestDraw();
  frame();
  expect(at(2)).toBeUndefined();
  expect(at(4)).toBeDefined();
});

it('空间站悬在行星上方，偏在一边：再放大，底下的行星也不消失', () => {
  map.setMode('2d');
  map.setBodies([
    body(1, 'star', [0, 0, 0], 1e8),
    body(2, 'planet', [1e12, 0, 0], 1e7),
    body(3, 'station', [1e12 + 8e6, 7e6, 0]),
  ]);
  frame();
  map.focus(3);
  map['camera'] = { ...map['camera'], distance: 1e5 };
  map.requestDraw();
  frame();
  expect(at(2)).toBeDefined();
  // 转进球里面：不画
  map['camera'] = { ...map['camera'], target: [1e12 + 8e6, 1e6, 0] };
  map.requestDraw();
  frame();
  expect(at(2)).toBeUndefined();
});
