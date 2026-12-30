/** 系内地图上按按钮放的特效：按一下、再按一下、放完、换星系 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOUD_FADE,
  CLOUD_OFF,
  CLOUD_ON,
  CLOUD_STILL,
} from '../../../../../../scripts/model-preview/shows.mjs';
import { MapShows } from '../simple/MapShows';

const { loadShow, loadShowTextures, made } = vi.hoisted(() => ({
  loadShow: vi.fn(),
  loadShowTextures: vi.fn(),
  made: [] as {
    vary: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    over: boolean;
  }[],
}));
vi.mock('../modelApi', () => ({ loadShow, loadShowTextures }));
vi.mock('../simple/AliveParts', () => ({ forCanvas: () => {} }));
vi.mock('../Show', () => ({
  Show: class {
    over = false;
    vary = vi.fn();
    dispose = vi.fn();
    constructor() {
      made.push(this);
    }
  },
}));

const GATE = 50000302;
const last = <T>(list: T[]): T | undefined => list[list.length - 1];
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const open = () => {
  const time = { value: 0 };
  const states: [number, string | undefined][] = [];
  const shows = new MapShows(
    time,
    () => {},
    (id, state) => states.push([id, state]),
  );
  return { time, states, shows };
};

beforeEach(() => {
  made.length = 0;
  loadShow.mockReset().mockResolvedValue({});
  loadShowTextures.mockReset().mockResolvedValue(new Map());
});

describe('光明之子', () => {
  it('按了才下载；再按一下是收起，收完释放', async () => {
    const { time, states, shows } = open();
    expect(loadShow).not.toHaveBeenCalled();
    shows.press(GATE, 'cloud', false);
    expect(states).toEqual([[GATE, 'loading']]);
    expect(shows.at(GATE)).toBeUndefined();
    await settle();
    expect(last(states)).toEqual([GATE, 'on']);
    expect(shows.at(GATE)?.reach).toBeGreaterThan(0);
    expect(made[0]!.vary).toHaveBeenLastCalledWith(CLOUD_ON);
    time.value = 100;
    shows.press(GATE, 'cloud', false);
    expect(made[0]!.vary).toHaveBeenLastCalledWith(CLOUD_OFF);
    expect(last(states)).toEqual([GATE, undefined]);
    time.value += CLOUD_FADE - 1;
    shows.sweep();
    expect(shows.at(GATE)).toBeDefined();
    time.value += 2;
    shows.sweep();
    expect(shows.at(GATE)).toBeUndefined();
    expect(made[0]!.dispose).toHaveBeenCalledOnce();
    expect(states).toHaveLength(3);
  });

  it('收到一半再按，又出现，不会被收掉', async () => {
    const { time, states, shows } = open();
    shows.press(GATE, 'cloud', false);
    await settle();
    shows.press(GATE, 'cloud', false);
    shows.press(GATE, 'cloud', false);
    expect(last(states)).toEqual([GATE, 'on']);
    time.value = CLOUD_FADE * 2;
    shows.sweep();
    expect(shows.at(GATE)).toBeDefined();
    expect(loadShow).toHaveBeenCalledOnce();
  });

  it('关着动画时直接是出现完的样子，再按马上收掉', async () => {
    const { shows } = open();
    shows.press(GATE, 'cloud', true);
    await settle();
    expect(made[0]!.vary).toHaveBeenLastCalledWith(CLOUD_STILL);
    shows.press(GATE, 'cloud', true);
    expect(shows.at(GATE)).toBeUndefined();
  });

  it('还在下载时再按是取消', async () => {
    const { states, shows } = open();
    shows.press(GATE, 'cloud', false);
    shows.press(GATE, 'cloud', false);
    await settle();
    expect(made).toHaveLength(0);
    expect(last(states)).toEqual([GATE, undefined]);
  });
});

describe('烟花', () => {
  it('放着的时候再按不管，放完收掉，可以再放', async () => {
    const { states, shows } = open();
    shows.press(1, 'fireworks', false);
    await settle();
    shows.press(1, 'fireworks', false);
    expect(loadShow).toHaveBeenCalledOnce();
    shows.sweep();
    expect(shows.at(1)).toBeDefined();
    made[0]!.over = true;
    shows.sweep();
    expect(shows.at(1)).toBeUndefined();
    expect(last(states)).toEqual([1, undefined]);
    shows.press(1, 'fireworks', false);
    expect(loadShow).toHaveBeenCalledTimes(2);
  });
});

it('没下成：提示失败，再按重新下', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  loadShow.mockRejectedValueOnce(new Error('HTTP 404'));
  const { states, shows } = open();
  shows.press(1, 'fireworks', false);
  await settle();
  expect(last(states)).toEqual([1, 'failed']);
  shows.press(1, 'fireworks', false);
  await settle();
  expect(last(states)).toEqual([1, 'on']);
});

it('换了星系：不在的都收掉，还在下载的也取消', async () => {
  const { shows } = open();
  shows.press(GATE, 'cloud', false);
  await settle();
  shows.press(1, 'fireworks', false);
  shows.keep((id) => id === 7);
  await settle();
  expect(made).toHaveLength(1);
  expect(made[0]!.dispose).toHaveBeenCalledOnce();
  expect(shows.at(GATE)).toBeUndefined();
});
