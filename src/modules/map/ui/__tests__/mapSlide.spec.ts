// @vitest-environment jsdom
/** 在页面里换星系：真的 MapView、useLocalMap、useCrossing 和 SystemMap，看画面往哪边移 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import i18n from '@/core/i18n';
import type { SystemMap } from '../systemMap';

const HOME = 30000142;
/** 从 HOME 看出去的四个方向：3D 按真实坐标，2D 按平面布局，两样故意不一致 */
const [EAST, WEST, HIGH, LOW] = [30000001, 30000002, 30000003, 30000004];
const PLACES: Record<number, { position: number[]; flat: number[] }> = {
  [HOME]: { position: [0, 0, 0], flat: [0, 0] },
  [EAST]: { position: [9, 0, 0], flat: [0, 9] },
  [WEST]: { position: [-9, 0, 0], flat: [0, -9] },
  [HIGH]: { position: [0, -9, 0], flat: [9, 0] },
  [LOW]: { position: [0, 9, 0], flat: [-9, 0] },
};

const maps = vi.hoisted(() => [] as SystemMap[]);
vi.mock('../systemMap', async (original) => {
  const real = await original<typeof import('../systemMap')>();
  return {
    ...real,
    SystemMap: class extends real.SystemMap {
      constructor(...args: ConstructorParameters<typeof real.SystemMap>) {
        super(...args);
        maps.push(this);
      }
    },
  };
});
vi.mock('../starMap', () => ({
  StarMap: function () {
    return new Proxy({ zoom: 100, view: {} } as Record<string, unknown>, {
      get: (target, key: string) => (key in target ? target[key] : () => undefined),
    });
  },
}));
vi.mock('@/modules/items', async (original) => ({
  ...(await original<object>()),
  loadSimpleModels: async () => undefined,
  loadPreloader: async () => undefined,
}));
vi.mock('@/shared/route/universe', async (original) => ({
  ...(await original<object>()),
  loadUniverse: async () => ({
    systems: new Map(
      Object.entries(PLACES).map(([id, place]) => [
        Number(id),
        {
          ...{ id: Number(id), name: `S${id}`, security: 0.9, factionID: 0 },
          ...{ regionID: 10000002, constellationID: 20000020, ...place },
        },
      ]),
    ),
    regions: new Map([[10000002, 'The Forge']]),
    constellations: new Map([[20000020, { regionID: 10000002, name: 'Kimotoro' }]]),
    jumpShips: [],
    jumpRangeBonus: 0,
  }),
}));
vi.mock('@/core/sde/gates', () => ({ loadGateGraph: async () => new Map() }));
vi.mock('../../domain/systemBodies', async (original) => ({
  ...(await original<object>()),
  loadSystemBodies: async (id: number, _lang: string, onProgress: (data: unknown) => void) => {
    const star = { id: 1, kind: 'star', name: 'Star', typeID: 0, typeName: '', radius: 1e8 };
    const data = {
      system: { name: { en: `S${id}`, zh: `S${id}` }, starID: 1, solarSystemID: id },
      bodies: [{ ...star, position: [0, 0, 0] }],
      ...{ loading: false, failed: 0, id },
    };
    onProgress(data);
    return data;
  },
}));

let MapView: Component;
// 第一次载入整页很慢，不能算进第一条的时限
beforeAll(async () => {
  MapView = (await import('../MapView.vue')).default;
}, 60_000);

let router: Router;
let page: VueWrapper;
let now: number;
let frames: FrameRequestCallback[];
const pass = (ms: number) => {
  for (let t = 0; t < ms; t += 16) {
    now += 16;
    for (const run of frames.splice(0)) run(now);
  }
};
const open = async (mode: '2d' | '3d') => {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/map/:inside(\\d+)?', name: 'map', component: MapView },
      ...['battle-report', 'types-showinfo', 'pi', 'about'].map((name) => ({
        ...{ path: `/${name}/:rest(.*)*`, name, component: { template: '<div />' } },
      })),
    ],
  });
  await router.push(`/map/${HOME}?view=${mode}`);
  page = mount({ template: '<router-view />' }, { global: { plugins: [i18n, router] } });
  await flushPromises();
  pass(800);
  const map = maps[maps.length - 1]!;
  map['camera'] = { ...map['camera'], yaw: 0, pitch: mode === '2d' ? Math.PI / 2 : 0 };
  map.requestDraw();
  pass(32);
  return map;
};
/** 和双击背景里的星系、按「进入」走的是同一条路 */
const enter = async (map: SystemMap, id: number) => {
  map['events'].onEnter!(id);
  await flushPromises();
  return map['journey'];
};

beforeEach(() => {
  [now, frames, maps.length] = [1000, [], 0];
  setActivePinia(createPinia());
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('matchMedia', () => ({
    ...{ matches: false, addEventListener() {}, removeEventListener() {} },
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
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
});
afterEach(() => {
  page.unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** 目标从哪边进来：x 向右，y 向下 */
const WAYS = {
  // 罗盘转正时东在右边；上下和星系坐标的 +Y 相反
  '3d': { [EAST]: [1, 0], [WEST]: [-1, 0], [HIGH]: [0, -1], [LOW]: [0, 1] },
  '2d': { [EAST]: [0, -1], [WEST]: [0, 1], [HIGH]: [1, 0], [LOW]: [-1, 0] },
} as const;
const each = (['3d', '2d'] as const).flatMap((mode) =>
  Object.entries(WAYS[mode]).map(([id, way]) => [mode, Number(id), way] as const),
);
it.each(each)('%s 去 %i：从 %j 滑进来，原来的往反方向滑出去', async (mode, id, [x, y]) => {
  const map = await open(mode);
  const journey = await enter(map, id);
  const { from, out } = journey!.slide;
  const long = Math.hypot(...from);
  expect([from[0] / long, from[1] / long]).toEqual([expect.closeTo(x, 5), expect.closeTo(y, 5)]);
  expect(out[0] * x + out[1] * y).toBeLessThanOrEqual(-600);
  // 出发的地方也对：远的走得久一些，背景从原来的星系经过
  expect(journey!.ms).toBeGreaterThan(800);
  expect(Math.hypot(...journey!.from)).toBe(0);
  expect(Math.hypot(...journey!.to)).toBe(9);
});

it.each([
  ['3d', EAST, HIGH],
  ['2d', HIGH, EAST],
] as const)('%s 途中改去别处：从当时经过的地方算方向', async (mode, first, second) => {
  const map = await open(mode);
  await enter(map, first);
  pass(450);
  // 往右走了一半：上面的那个现在在左上方
  const { from } = (await enter(map, second))!.slide;
  expect(from[0]).toBeLessThan(-100);
  expect(from[1]).toBeLessThan(-100);
});

it('刚出发就后退：往反方向走', async () => {
  const map = await open('2d');
  await enter(map, HIGH);
  const { from } = (await enter(map, HOME))!.slide;
  expect(from[0]).toBeLessThan(-700);
});
