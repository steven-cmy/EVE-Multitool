// @vitest-environment jsdom
/** 进星系后的后台下载：什么时候开始、什么时候停 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PRESETS } from '@/shared/quality/quality';
import type { SystemBody } from '../../domain/systemBodies';
import { NO_GATES } from '../gateView';
import { SystemMap } from '../systemMap';

const fake = vi.hoisted(() => ({
  pack: true,
  busy: false,
  change: () => {},
  stop: vi.fn(),
  start: vi.fn(),
}));
vi.mock('@/modules/items', () => ({
  loadSimpleModels: async () => (change: () => void) => {
    fake.change = change;
    return {
      busy: () => fake.busy,
      moving: false,
      ready: () => true,
      begin() {},
      draw: () => true,
      preload() {},
      lookOfStation: () => undefined,
      setQuality() {},
      dispose() {},
    };
  },
  loadPreloader: async () =>
    fake.pack
      ? {
          lookOfStation: (id: number) => (id === 3 ? 33 : undefined),
          keyOf: (parts: { graphicID: number }[]) =>
            parts.map(({ graphicID }) => graphicID).join() || undefined,
          start: fake.start,
        }
      : undefined,
}));

let map: SystemMap;
let hidden = false;
const body = (id: number, kind: string, x: number) =>
  ({
    id,
    kind,
    name: '',
    typeID: 0,
    typeName: '',
    position: [x, 0, 0],
    model: { graphicID: id, radius: 1000 },
  }) as unknown as SystemBody;
const bodies = [body(3, 'station', 1), body(1, 'gate', 9e9), body(2, 'gate', 1e9)];
const wait = async (ms: number) => {
  vi.advanceTimersByTime(ms);
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
/** 上次开始时的先后 */
const keys = () => (fake.start.mock.lastCall![0] as { key: string }[]).map(({ key }) => key);
const turnPage = (away: boolean) => {
  hidden = away;
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  Object.assign(fake, { pack: true, busy: false });
  hidden = false;
  vi.clearAllMocks();
  fake.start.mockReturnValue(fake.stop);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => new Proxy({}, { get: () => () => undefined, set: () => true })) as never,
  );
  const box = document.createElement('div');
  document.body.append(box);
  map = new SystemMap(box, { onPick: vi.fn(), onMenu: vi.fn() }, () => '#888888');
});
afterEach(() => {
  map.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('停留 1 秒才开始，近的星门在前，空间站用自己的外观', async () => {
  map.setBodies(bodies);
  await wait(999);
  expect(fake.start).not.toHaveBeenCalled();
  await wait(1);
  expect(keys()).toEqual(['2', '1', '33']);
});

it('不到 1 秒离开，或者实体没到齐，一个也不下', async () => {
  map.setBodies(bodies);
  await wait(900);
  map.pause();
  await wait(5000);
  map.resume();
  map.setBodies(bodies, true);
  await wait(5000);
  expect(fake.start).not.toHaveBeenCalled();
});

it('离开、换星系、进后台时中止；回来接着下', async () => {
  map.setBodies(bodies);
  await wait(1000);
  turnPage(true);
  expect(fake.stop).toHaveBeenCalledTimes(1);
  await wait(5000);
  turnPage(false);
  await wait(1000);
  expect(fake.start).toHaveBeenCalledTimes(2);
  // 没有在后台待过：不重来
  turnPage(false);
  await wait(1000);
  expect(fake.start).toHaveBeenCalledTimes(2);
  map.setBodies([], true);
  expect(fake.stop).toHaveBeenCalledTimes(2);
  map.setBodies(bodies);
  await wait(1000);
  map.pause();
  expect(fake.stop).toHaveBeenCalledTimes(3);
});

it('路线、种类、精细度变了才重排', async () => {
  map.setBodies(bodies);
  await wait(1000);
  map.setGates({ ...NO_GATES }, true);
  map.setHidden(new Set(), false);
  map.setQuality({ ...PRESETS.medium, lights: false }, false);
  await wait(1000);
  expect(fake.start).toHaveBeenCalledTimes(1);
  map.setGates({ ...NO_GATES, onward: 1 }, true);
  await wait(1000);
  expect(keys()).toEqual(['1', '2', '33']);
  map.setHidden(new Set(['station']), false);
  await wait(1000);
  expect(keys()).toEqual(['1', '2']);
  map.setQuality(PRESETS.low, false);
  await wait(1000);
  expect(fake.start).toHaveBeenCalledTimes(4);
});

it('选中的在下载时，后台等着', async () => {
  map.setBodies(bodies);
  map.setSelected(3, undefined, '');
  await wait(1000);
  const idle = fake.start.mock.lastCall![2] as () => Promise<void>;
  const done = vi.fn();
  fake.busy = true;
  void idle().then(done);
  fake.change();
  await wait(0);
  expect(done).not.toHaveBeenCalled();
  fake.busy = false;
  fake.change();
  await wait(0);
  expect(done).toHaveBeenCalled();
});

it('省流量、网慢、没有打包数据时一个也不下', async () => {
  for (const connection of [{ saveData: true }, { effectiveType: '3g' }]) {
    vi.stubGlobal('navigator', { connection });
    map.setBodies(bodies);
    await wait(2000);
  }
  vi.unstubAllGlobals();
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  fake.pack = false;
  map.setBodies(bodies);
  await wait(2000);
  expect(fake.start).not.toHaveBeenCalled();
});
