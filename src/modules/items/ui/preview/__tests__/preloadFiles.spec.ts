import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { preloadFiles } from '../simple/preloadFiles';

vi.mock('@/core/sde/queries', () => ({ getSdeRecord: async () => undefined }));

interface Call {
  url: string;
  signal: AbortSignal;
  end: (status?: number) => void;
}
let calls: Call[] = [];
let turn = 0;
/** 每条测试用不同的地址：取过的整个页面都记着 */
const name = (n: number | string) => `/${turn}/${n}`;
const urls = () => calls.map(({ url }) => url);
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const jobs = (...groups: (number | string)[][]) =>
  groups.map((files, i) => ({ key: String(i), files: async () => files.map(name) }));
const end = async (index: number, status = 200) => {
  calls[index]!.end(status);
  await settle();
};

beforeEach(() => {
  turn++;
  calls = [];
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
    let resolve: (response: Response) => void = () => {};
    let reject: (error: Error) => void = () => {};
    const promise = new Promise<Response>((done, fail) => {
      [resolve, reject] = [done, fail];
    });
    signal.addEventListener('abort', () => reject(signal.reason as Error));
    calls.push({
      url,
      signal,
      end: (status = 200) => resolve(new Response(status === 200 ? 'x' : null, { status })),
    });
    return promise;
  });
});
afterEach(() => vi.unstubAllGlobals());

it('同时最多两个，按先后取；取过的不再请求', async () => {
  preloadFiles(jobs([1, 2], [2, 3]));
  await settle();
  expect(urls()).toEqual([1, 2].map(name));
  await end(1);
  expect(urls()).toEqual([1, 2, 3].map(name));
  await end(0);
  await end(2);
  preloadFiles(jobs([1, 2, 3, 4]));
  await settle();
  expect(urls()).toEqual([1, 2, 3, 4].map(name));
});

it('停止时中止进行中的，不开始新的；没取完的下次再取', async () => {
  const stop = preloadFiles(jobs([1, 2, 3]));
  await settle();
  stop();
  await settle();
  expect(calls.every(({ signal }) => signal.aborted)).toBe(true);
  expect(calls).toHaveLength(2);
  preloadFiles(jobs([1]));
  await settle();
  expect(urls()[2]).toBe(name(1));
});

it.each([429, 503])('%i 时停下，进行中的不管', async (status) => {
  preloadFiles(jobs([1, 2, 3, 4]));
  await settle();
  await end(0, status);
  await end(1);
  expect(calls).toHaveLength(2);
  expect(calls[1]!.signal.aborted).toBe(false);
});

it('连着三个失败时停下，中间有成的重新数；失败的下次再取', async () => {
  preloadFiles(jobs([1, 2, 3, 4, 5, 6, 7, 8]), { parallel: 1 });
  await settle();
  for (const [i, status] of [500, 404, 200, 500, 500, 500].entries()) await end(i, status);
  expect(urls()).toEqual([1, 2, 3, 4, 5, 6].map(name));
  preloadFiles(jobs([1, 3]));
  await settle();
  expect(urls().slice(6)).toEqual([name(1)]);
});

it('正在看的东西没下完时不开始新的', async () => {
  let go = () => {};
  let busy = false;
  const idle = () => (busy ? new Promise<void>((resolve) => (go = resolve)) : Promise.resolve());
  preloadFiles(jobs([1, 2]), { parallel: 1, idle });
  await settle();
  busy = true;
  await end(0);
  expect(calls).toHaveLength(1);
  busy = false;
  go();
  await settle();
  expect(calls).toHaveLength(2);
});
