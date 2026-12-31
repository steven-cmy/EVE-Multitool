/** 模型画出来之前先备好：分到几帧里做，一帧只换上一个 */
import { Group, type PerspectiveCamera, type Scene, Texture, type WebGLRenderer } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Turns, Warmer } from '../simple/warm';

let frames: (() => void)[] = [];
const frame = async () => {
  const now = frames;
  frames = [];
  for (const run of now) run();
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
beforeEach(() => {
  frames = [];
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('一帧里做到用完时间为止，剩下的下一帧再做', async () => {
  const turns = new Turns();
  const done: number[] = [];
  for (const id of [1, 2, 3, 4]) {
    void turns.add(() => {
      done.push(id);
      vi.advanceTimersByTime(3);
    });
  }
  expect(done).toEqual([]);
  await frame();
  expect(done).toEqual([1, 2]);
  await frame();
  expect(done).toEqual([1, 2, 3, 4]);
  expect(frames).toHaveLength(0);
});

it('一帧只换上一个；页面在后台没有下一帧时也往下走', async () => {
  const turns = new Turns();
  const done: number[] = [];
  for (const id of [1, 2, 3]) void turns.add(() => done.push(id), true);
  await frame();
  expect(done).toEqual([1]);
  await frame();
  expect(done).toEqual([1, 2]);
  vi.advanceTimersByTime(100);
  expect(done).toEqual([1, 2, 3]);
});

it('着色器没编译好就等着，太久了也不再等；取消了的不传贴图', async () => {
  let ready = () => {};
  const renderer = {
    compileAsync: vi.fn(() => new Promise<void>((done) => (ready = done))),
    initTexture: vi.fn(),
  };
  const warmer = new Warmer(
    renderer as unknown as WebGLRenderer,
    {} as Scene,
    {} as PerspectiveCamera,
  );
  const abort = new AbortController();
  const [first, second] = [vi.fn(), vi.fn()];
  void warmer.compile(new Group(), abort.signal).then(first);
  await frame();
  expect(renderer.compileAsync).toHaveBeenCalledOnce();
  expect(first).not.toHaveBeenCalled();
  ready();
  await frame();
  expect(first).toHaveBeenCalledOnce();
  void warmer.compile(new Group(), abort.signal).then(second);
  await frame();
  vi.advanceTimersByTime(8000);
  await frame();
  expect(second).toHaveBeenCalledOnce();
  const refused = vi.fn();
  void warmer.upload(new Texture(), abort.signal).catch(refused);
  abort.abort();
  await frame();
  expect(refused).toHaveBeenCalledOnce();
  expect(renderer.initTexture).not.toHaveBeenCalled();
});
