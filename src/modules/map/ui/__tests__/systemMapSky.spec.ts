// @vitest-environment jsdom
/** 系内地图背景里的其他星系：指着、点了、什么时候重画 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { add, cameraAxes, scale } from '@/shared/orbit/camera';
import { skyStars } from '../../domain/sky';
import type { MapSystem } from '@/shared/route/types';
import type { SystemBody } from '../../domain/systemBodies';
import { SystemMap } from '../systemMap';

vi.mock('@/modules/items', () => ({
  loadSimpleModels: async () => undefined,
  loadPreloader: async () => undefined,
}));

let frames: FrameRequestCallback[] = [];
let still = true;
const events = {
  ...{ onPick: vi.fn(), onMenu: vi.fn(), onLinkMenu: vi.fn() },
  ...{ onLink: vi.fn(), onEnter: vi.fn() },
};
let texts: string[] = [];
let map: SystemMap;
const body = (id: number, kind: string, position: readonly number[], radius?: number) =>
  ({ id, kind, name: `b${id}`, typeID: 0, typeName: '', position, radius }) as SystemBody;
const frame = () => {
  const now = frames;
  frames = [];
  for (const run of now) run(performance.now());
};
/** 刚打开时朝这个方向看；星系摆在正前方 10 光年，往右、往上偏这么多 */
const { right, up, forward } = cameraAxes({
  ...{ target: [0, 0, 0], distance: 1, yaw: 0, pitch: 0.4 },
});
const place = (id: number, x: number, y: number) => {
  const at = add(scale(forward, id === 1 ? 0 : 10), add(scale(right, x), scale(up, y)));
  return {
    ...{ id, name: `S${id}`, position: [-at[0], -at[1], at[2]] },
    ...{ flat: [x, y], regionID: 1, security: 0.5 },
  } as unknown as MapSystem;
};
const stars = skyStars([place(1, 0, 0), place(2, 2, 0), place(3, -2, 1)], () => ({
  security: '0.5',
  color: '#ffff00',
  region: 'Domain',
}));
/** 两颗在画面上的位置 */
let TWO: readonly [number, number];
let THREE: readonly [number, number];
const fire = (type: string, x: number, y: number, pointerType = 'mouse', pointerId = 1) => {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
  Object.assign(event, { pointerId, pointerType });
  map['canvas'].dispatchEvent(event);
};
const tap = (x: number, y: number, kind = 'mouse', wait = 1000) => {
  fire('pointerdown', x, y, kind);
  fire('pointerup', x, y, kind);
  vi.advanceTimersByTime(wait);
};
const twice = (x: number, y: number, kind = 'mouse') => {
  tap(x, y, kind, 100);
  tap(x, y, kind);
};

beforeEach(() => {
  [frames, still, texts] = [[], true, []];
  for (const spy of Object.values(events)) spy.mockClear();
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
          if (key === 'fillText') return (text: string) => texts.push(text);
          if (key.endsWith('Gradient')) return () => ({ addColorStop() {} });
          return () => undefined;
        },
      }) as never,
  );
  const box = document.createElement('div');
  Object.defineProperties(box, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  map = new SystemMap(box, events, () => '#888888');
  map.setBodies([body(1, 'star', [0, 0, 0], 1e8), body(2, 'gate', [1e12, 0, 0])]);
  map.setSky(stars, 1);
  map.reset();
  frame();
  [TWO, THREE] = [map['sky'].spot(2)!, map['sky'].spot(3)!];
});
afterEach(() => {
  map.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('指着时写出名称、安全等级和星域，单击只选中，双击才进去', () => {
  fire('pointermove', TWO[0] + 4, TWO[1]);
  frame();
  expect(texts.join('')).toContain('S2 0.5 Domain');
  expect(map['canvas'].style.cursor).toBe('pointer');
  tap(...TWO);
  expect(events.onLink).toHaveBeenCalledExactlyOnceWith(2, expect.anything());
  expect(events.onEnter).not.toHaveBeenCalled();
  twice(...THREE);
  expect(events.onLink).toHaveBeenCalledTimes(2);
  expect(events.onEnter).toHaveBeenCalledExactlyOnceWith(3);
  expect(events.onPick).not.toHaveBeenCalled();
});

it('离得不够近的，照旧算点在空白处', () => {
  tap(TWO[0], TWO[1] + 12);
  expect(events.onLink).not.toHaveBeenCalled();
  expect(events.onPick).toHaveBeenCalledWith(undefined);
});

it('拖动、双指缩放以后松手不算点', () => {
  fire('pointerdown', TWO[0] - 60, TWO[1]);
  fire('pointermove', ...TWO);
  fire('pointerup', ...TWO);
  expect(events.onLink).not.toHaveBeenCalled();
  fire('pointerdown', ...TWO, 'touch', 1);
  fire('pointerdown', ...THREE, 'touch', 2);
  fire('pointerup', ...THREE, 'touch', 2);
  fire('pointerup', ...TWO, 'touch', 1);
  expect(events.onLink).not.toHaveBeenCalled();
});

it('实体盖着的星不能点，选中的是实体', () => {
  const gate = map['drawn'].find(({ body: { id } }) => id === 2)!;
  Object.assign(gate, { x: TWO[0], y: TWO[1] });
  twice(gate.x, gate.y);
  expect(events.onLink).not.toHaveBeenCalled();
  expect(events.onEnter).not.toHaveBeenCalled();
  expect(events.onPick).toHaveBeenCalledWith(2);
});

it('触屏：点一下选中并写出名称，慢慢再点还是选中，点两下才进去', () => {
  tap(...TWO, 'touch');
  tap(...TWO, 'touch');
  expect(events.onEnter).not.toHaveBeenCalled();
  frame();
  expect(texts.join('')).toContain('S2 0.5 Domain');
  twice(...THREE, 'touch');
  expect(events.onEnter).toHaveBeenCalledExactlyOnceWith(3);
});

it('选中的一直圈着、写着名称；双击实体仍是对准它，双击空白什么都不做', () => {
  map.setChosen(2);
  frame();
  expect(texts.join('')).toContain('S2 0.5 Domain');
  const gate = map['drawn'].find(({ body: { id } }) => id === 2)!;
  const center = vi.spyOn(map, 'center').mockImplementation(() => undefined);
  twice(gate.x, gate.y);
  twice(20, 20);
  expect(center).toHaveBeenCalledExactlyOnceWith(2);
  expect(events.onEnter).not.toHaveBeenCalled();
});

it('镜头没转就不重画那几千个点，静止时整张都不画', () => {
  const { painted } = map['sky'];
  fire('pointermove', ...TWO);
  frame();
  map.setSelected(2, undefined, '');
  frame();
  expect(map['sky'].painted).toBe(painted);
  expect(frames).toHaveLength(0);
});

it('没有真实位置的星系，和关掉了的时候，背景是空的', () => {
  map.setSky(stars, 99);
  frame();
  tap(...TWO);
  map.setSky([], 1);
  frame();
  tap(...TWO);
  expect(events.onLink).not.toHaveBeenCalled();
});

it('2D 里什么都没有：不画、指不着、点不到；换回 3D 又有了', () => {
  map.setMode('2d');
  frame();
  const { painted } = map['sky'];
  fire('pointermove', ...TWO);
  map.requestDraw();
  frame();
  tap(...TWO);
  expect(texts.join('')).not.toContain('S2');
  expect(map['sky'].painted).toBe(painted);
  expect(events.onLink).not.toHaveBeenCalled();
  expect(events.onPick).toHaveBeenCalledWith(undefined);
  map.setMode('3d');
  frame();
  fire('pointermove', ...TWO);
  frame();
  expect(texts.join('')).toContain('S2');
});
