// @vitest-environment jsdom
/** 系内地图里按特效按钮：模型没准备好时先记着，看不见时移过去 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { facingOf } from '../../domain/facing';
import type { SystemBody } from '../../domain/systemBodies';
import { SystemMap } from '../systemMap';

const { models, ready, setup } = vi.hoisted(() => {
  let open = () => {};
  const wait = new Promise<void>((done) => (open = done));
  return {
    models: {
      press: vi.fn(),
      keepShows: vi.fn(),
      preload: vi.fn(),
      setQuality: vi.fn(),
      begin: vi.fn(),
      dispose: vi.fn(),
      ready: () => false,
      busy: () => false,
      draw: () => false,
      lookOfStation: () => undefined,
    },
    ready: { open, wait },
    setup: { works: true },
  };
});
vi.mock('@/modules/items', () => ({
  loadSimpleModels: async () => {
    if (!setup.works) throw new Error('no WebGL');
    await ready.wait;
    return () => models;
  },
  loadPreloader: async () => undefined,
}));

const gate = {
  ...{ id: 2, kind: 'gate', name: 'g', typeID: 1, typeName: '', position: [1e12, 0, 0] },
  model: { radius: 6000, graphicID: 1 },
} as unknown as SystemBody;
const station = {
  ...{ id: 60003760, kind: 'station', name: 'Jita IV - Moon 4', typeID: 1, typeName: '' },
  ...{ position: [2e12, 0, 0], model: { radius: 7e4, graphicID: 3 } },
} as unknown as SystemBody;
const star = {
  ...{ id: 1, kind: 'star', name: 's', typeID: 0, typeName: '', position: [0, 0, 0], radius: 1e8 },
} as unknown as SystemBody;
let map: SystemMap;
const onShow = vi.fn();

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => new Proxy({}, { get: () => () => ({ width: 10, addColorStop() {} }) }) as never,
  );
  const box = document.createElement('div');
  Object.defineProperties(box, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  map = new SystemMap(box, { onPick: vi.fn(), onMenu: vi.fn(), onShow }, () => '#888888');
  map.setBodies([star, gate]);
});
afterEach(() => {
  map.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('模型没准备好时按钮先写在下载，好了再放；离得远就移过去', async () => {
  const go = vi.fn();
  Object.assign(map, { flyTo: go });
  map.press(2, 'cloud', 72000, true);
  expect(onShow).toHaveBeenCalledWith(2, 'loading');
  expect(models.press).not.toHaveBeenCalled();
  expect(go).toHaveBeenCalledWith(
    expect.objectContaining({ target: gate.position, distance: 144000 }),
  );
  ready.open();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(models.press).toHaveBeenCalledExactlyOnceWith(2, 'cloud');

  go.mockClear();
  map['camera'] = { ...map['camera'], target: gate.position, distance: 100000 };
  map.press(2, 'cloud', 72000, true);
  // 收起来时不动镜头
  map['camera'] = { ...map['camera'], target: [0, 0, 0], distance: 1e12 };
  map.press(2, 'cloud', 72000, false);
  expect(models.press).toHaveBeenCalledTimes(3);
  expect(go).not.toHaveBeenCalled();

  // 换星系：把还在的实体告诉模型
  map.setBodies([star]);
  const has = models.keepShows.mock.lastCall![0] as (id: number) => boolean;
  expect([has(1), has(2)]).toEqual([true, false]);
});

it('这台设备画不了模型时提示失败，再按也一样，不会一直写在下载', async () => {
  setup.works = false;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  onShow.mockClear();
  map.press(2, 'cloud', 72000, true);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(onShow).toHaveBeenLastCalledWith(2, 'failed');
  map.press(2, 'cloud', 72000, true);
  expect(onShow).toHaveBeenLastCalledWith(2, 'failed');
  setup.works = true;
});

it('游戏里单独摆过朝向的，模型跟着转；没写的星门照旧正对目的地', () => {
  const partOf = (body: SystemBody) => map['partsOf'](body)[0]!;
  expect(partOf(station)).toEqual({ graphicID: 3, rotation: facingOf(60003760) });
  expect(partOf({ ...station, id: 60000001 }).rotation).toBeUndefined();
  expect(partOf(gate).rotation).toBeUndefined();
  expect(partOf({ ...gate, id: 50016490 }).rotation).toEqual(facingOf(50016490));
});
