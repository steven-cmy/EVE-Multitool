// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import i18n from '@/core/i18n';
import type { SystemBody } from '../../domain/systemBodies';

const JITA = 30000142;
const PERIMETER = 30000144;
const HOLE = 31000005;
const GATE = 50001248;
const PLANET = 40009077;
const MOON = 40009078;

interface Events {
  onPick: (id: number | undefined, keys?: { ctrl: boolean; shift: boolean }) => void;
  onLink: (id: number, keys: { ctrl: boolean; shift: boolean }) => void;
  onEnter: (id: number) => void;
}
const { stars, locals } = vi.hoisted(() => ({
  stars: [] as { events: Events; calls: unknown[][] }[],
  locals: [] as { events: Events; calls: unknown[][] }[],
}));
/** 不画图，只记下叫了什么 */
const fake = (list: typeof stars, at: number) =>
  function (...args: unknown[]) {
    const calls: unknown[][] = [];
    const known: Record<string, unknown> = { zoom: 100, view: {} };
    const instance = new Proxy(known, {
      get: (target, key: string) =>
        key in target
          ? target[key]
          : (...given: unknown[]) => {
              calls.push([key, ...given]);
            },
    });
    list.push({ events: args[at] as Events, calls });
    return instance;
  };
vi.mock('../starMap', () => ({ StarMap: fake(stars, 2) }));
vi.mock('../systemMap', () => ({ SystemMap: fake(locals, 1) }));

const system = (id: number, name: string, flat?: [number, number]) => ({
  id,
  name,
  regionID: 10000002,
  constellationID: 20000020,
  factionID: 0,
  security: 0.9,
  position: [0, 0, 0],
  flat,
});
vi.mock('@/shared/route/universe', async (original) => ({
  ...(await original<object>()),
  loadUniverse: async () => ({
    systems: new Map([
      [JITA, system(JITA, 'Jita', [0, 0])],
      [PERIMETER, system(PERIMETER, 'Perimeter', [1, 0])],
      [HOLE, system(HOLE, 'Thera')],
    ]),
    regions: new Map([[10000002, 'The Forge']]),
    constellations: new Map([[20000020, { regionID: 10000002, name: 'Kimotoro' }]]),
    jumpShips: [],
    jumpRangeBonus: 0,
  }),
}));
vi.mock('@/core/sde/gates', () => ({
  loadGateGraph: async () =>
    new Map([
      [JITA, [PERIMETER]],
      [PERIMETER, [JITA]],
    ]),
}));
const body = (id: number, kind: string, name: string, extra: Partial<SystemBody> = {}) => ({
  id,
  kind,
  name,
  typeID: 0,
  typeName: '',
  position: [id, 0, 0],
  ...extra,
});
vi.mock('../../domain/systemBodies', async (original) => ({
  ...(await original<object>()),
  loadSystemBodies: async (id: number, _lang: string, onProgress: (data: unknown) => void) => {
    const data = {
      system: { name: { en: 'Jita', zh: 'Jita' }, starID: 1 },
      bodies: [
        body(1, 'star', 'Star'),
        body(PLANET, 'planet', 'Planet I'),
        body(MOON, 'moon', 'Moon 1', { parentID: PLANET }),
        body(GATE, 'gate', 'Gate', {
          destination: { systemID: PERIMETER, gateID: 50001249, name: 'Perimeter', security: 1 },
        }),
      ],
      loading: false,
      failed: 0,
      id,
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
const open = async (path: string) => {
  const empty = { template: '<div />' };
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/map/:inside(\\d+)?', name: 'map', component: MapView },
      { path: '/:rest(.*)*', name: 'other', component: empty },
      { path: '/type/:typeid', name: 'types-showinfo', component: empty },
      { path: '/about', name: 'about', component: empty },
      { path: '/pi', name: 'pi', component: empty },
      { path: '/battle-report', name: 'battle-report', component: empty },
      { path: '/wormhole/system/:system', name: 'wormhole-system', component: empty },
    ],
  });
  await router.push(path);
  page = mount({ template: '<router-view />' }, { global: { plugins: [i18n, router] } });
  await flushPromises();
};
const at = () => router.currentRoute.value;
const tab = (id: string) => page.find(`[data-test="panel-${id}"]`);
const back = async (steps = -1) => {
  router.go(steps);
  await new Promise((done) => setTimeout(done, 20));
  await flushPromises();
};

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  stars.length = locals.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 503 })),
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    // 过渡直接到位
    matches: query.includes('reduced-motion'),
    media: query,
  }));
});
afterEach(() => {
  page?.unmount();
  vi.unstubAllGlobals();
});

describe('星图和星系里面在同一页', () => {
  it('地址决定打开哪一层，总是写明 2D 还是 3D', async () => {
    await open('/map');
    expect(at().query.view).toBe('2d');
    expect(stars).toHaveLength(1);
    expect(locals).toHaveLength(0);
    page.unmount();
    await open(`/map/${JITA}?select=${PLANET}`);
    expect(locals).toHaveLength(1);
    expect(at().query).toMatchObject({ select: String(PLANET), view: '2d' });
    expect(at().query.system).toBeUndefined();
    expect(tab('selected').attributes('aria-selected')).toBe('true');
  });

  it('只有用户点按钮换的才记住 2D / 3D', async () => {
    await open('/map?view=3d');
    expect(localStorage.getItem('map.view')).toBeNull();
    await page.find('[data-test="map-2d"]').trigger('click');
    await flushPromises();
    expect(localStorage.getItem('map.view')).toBe('2d');
    expect(at().query.view).toBe('2d');
  });

  it('没选中实体时没有“选中”，点空白处取消后回到“星系”', async () => {
    await open(`/map/${JITA}`);
    expect(tab('selected').exists()).toBe(false);
    expect(tab('list').exists()).toBe(true);
    locals[0]!.events.onPick(PLANET);
    await flushPromises();
    expect(tab('selected').attributes('aria-selected')).toBe('true');
    locals[0]!.events.onPick(undefined);
    await flushPromises();
    expect(tab('selected').exists()).toBe(false);
    expect(tab('system').attributes('aria-selected')).toBe('true');
    expect(at().query.select).toBeUndefined();
  });

  it('点星系名回到星图，没有“实体”标签；后退又回到里面', async () => {
    await open(`/map/${JITA}`);
    await tab('list').trigger('click');
    await page.find('[data-test="map-header"] dd:last-of-type a[title]').trigger('click');
    await flushPromises();
    expect(at().params.inside).toBeFalsy();
    expect(at().query.system).toBe(String(JITA));
    expect(tab('list').exists()).toBe(false);
    expect(tab('system').attributes('aria-selected')).toBe('true');
    await back();
    expect(at().params.inside).toBe(String(JITA));
    expect(tab('list').exists()).toBe(true);
  });

  it('后退只改层级和选中，着色和路线不变', async () => {
    await open(`/map/${JITA}?color=stations&from=${JITA}&to=${PERIMETER}`);
    await router.push({ name: 'map', params: { inside: PERIMETER } });
    await flushPromises();
    expect(at().query).toMatchObject({ color: 'stations', to: String(PERIMETER) });
    await page.find('[data-test="map-2d"]').trigger('click');
    await flushPromises();
    await back();
    expect(at().params.inside).toBe(String(JITA));
    expect(at().query).toMatchObject({ color: 'stations', to: String(PERIMETER), view: '3d' });
  });

  it('单击别的星系只看它的信息，按钮或双击才进去；点空白处换回来', async () => {
    await open(`/map/${JITA}`);
    const button = () => page.find('[data-test="enter-system"]');
    const chosen = () => locals[0]!.calls.filter(([name]) => name === 'setChosen').pop()![1];
    const link = async () => {
      locals[0]!.events.onLink(PERIMETER, { ctrl: false, shift: false });
      await flushPromises();
    };
    await link();
    expect(at().params.inside).toBe(String(JITA));
    expect(page.find('.detail h2').text()).toContain('Perimeter');
    expect(chosen()).toBe(PERIMETER);
    locals[0]!.events.onPick(undefined);
    await flushPromises();
    expect(button().exists()).toBe(false);
    expect(chosen()).toBeUndefined();
    await link();
    await button().trigger('click');
    await flushPromises();
    expect(at().params.inside).toBe(String(PERIMETER));
    expect(button().exists()).toBe(false);
    locals[0]!.events.onEnter(JITA);
    await flushPromises();
    expect(at().params.inside).toBe(String(JITA));
  });

  it('空地址回到星图，选中的不变', async () => {
    await open(`/map/${JITA}`);
    await router.push('/map');
    await flushPromises();
    expect(at().params.inside).toBeFalsy();
    expect(at().query.system).toBe(String(JITA));
  });

  it('进出各留一条记录，选中等不留', async () => {
    await open('/other');
    await router.push('/map');
    await flushPromises();
    stars[0]!.events.onPick(PERIMETER, { ctrl: false, shift: false });
    await flushPromises();
    expect(at().query.system).toBe(String(PERIMETER));
    await router.push({ name: 'map', params: { inside: PERIMETER } });
    await flushPromises();
    locals[0]!.events.onPick(PLANET);
    await flushPromises();
    await back();
    expect(at().query.system).toBe(String(PERIMETER));
    await back();
    expect(at().name).toBe('other');
  });

  it('从虫洞回星图时换成 3D，但不记住', async () => {
    await open(`/map/${HOLE}?view=2d`);
    await router.push('/map');
    await flushPromises();
    expect(at().query.view).toBe('3d');
    expect(localStorage.getItem('map.view')).toBeNull();
  });

  it('地图区域拦下页面级双指手势，单指不拦', async () => {
    await open('/map');
    const stage = page.find('.stage').element as HTMLElement;
    const gesture = new Event('gesturestart', { cancelable: true });
    stage.dispatchEvent(gesture);
    expect(gesture.defaultPrevented).toBe(true);
    const pinch = new Event('touchmove', { cancelable: true });
    Object.defineProperty(pinch, 'touches', { value: [{}, {}] });
    stage.dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(true);
    const drag = new Event('touchmove', { cancelable: true });
    Object.defineProperty(drag, 'touches', { value: [{}] });
    stage.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(false);
  });

  it('实体列表：卫星收着，选中卫星时展开；换标签后还记得', async () => {
    await open(`/map/${JITA}`);
    await tab('list').trigger('click');
    const moons = () => page.find(`[data-test="moons-${PLANET}"]`);
    expect(moons().attributes('aria-expanded')).toBe('false');
    expect(page.find('.moons').exists()).toBe(false);
    await moons().trigger('click');
    expect(page.find('.moons').text()).toContain('Moon 1');
    await tab('marks').trigger('click');
    await tab('list').trigger('click');
    expect(moons().attributes('aria-expanded')).toBe('true');
  });
});
